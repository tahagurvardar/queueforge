import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import type { ScenarioConfig } from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import { IndexedDbQueueForgeRepository } from "../src/features/persistence/indexeddb-repository";
import { MemoryQueueForgeRepository } from "../src/features/persistence/memory-repository";
import { RepositoryError } from "../src/features/persistence/repository";
import {
  PersistenceProvider,
  usePersistence,
} from "../src/features/persistence/persistence-provider";
import { scenarioFixture } from "./phase-three-fixtures";

function Consumer(): ReactNode {
  const persistence = usePersistence();
  return (
    <div>
      <span>{persistence.availability}</span>
      <span data-testid="scenario-count">{persistence.scenarios.length}</span>
      <button
        onClick={() =>
          void persistence
            .saveScenario(scenarioFixture())
            .catch(() => undefined)
        }
      >
        Save fixture
      </button>
      <div role="status">{persistence.announcement}</div>
    </div>
  );
}

class FailingSaveRepository extends MemoryQueueForgeRepository {
  public failSaves = false;

  public override async saveScenario(
    config: ScenarioConfig,
  ): Promise<Awaited<ReturnType<MemoryQueueForgeRepository["saveScenario"]>>> {
    if (this.failSaves) {
      throw new RepositoryError(
        "QUOTA_EXCEEDED",
        "The browser does not have enough local storage for this record.",
      );
    }
    return super.saveScenario(config);
  }
}

class ClosableMemoryRepository extends MemoryQueueForgeRepository {
  public closeCount = 0;

  public close(): void {
    this.closeCount += 1;
  }
}

describe("PersistenceProvider", () => {
  it("loads and refreshes an injected repository after actions", async () => {
    const repository = new MemoryQueueForgeRepository({
      createId: () => "provider-scenario",
      now: () => "2026-07-01T00:00:00.000Z",
    });
    render(
      <StrictMode>
        <PersistenceProvider repository={repository}>
          <Consumer />
        </PersistenceProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByText("available")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() =>
      expect(screen.getByTestId("scenario-count").textContent).toBe("1"),
    );
    expect(screen.getAllByRole("status").at(-1)?.textContent).toContain(
      "Scenario saved",
    );
  });

  it("reports unavailable IndexedDB without throwing", async () => {
    render(
      <PersistenceProvider
        repository={new IndexedDbQueueForgeRepository({ indexedDb: null })}
      >
        <Consumer />
      </PersistenceProvider>,
    );
    await waitFor(() => expect(screen.getByText("unavailable")).toBeTruthy());
    expect(
      screen.getAllByText(/does not provide IndexedDB/i).length,
    ).toBeGreaterThan(0);
  });

  it("retains previously loaded records after a failed write", async () => {
    const repository = new FailingSaveRepository({
      createId: () => "retained-scenario",
      now: () => "2026-07-02T00:00:00.000Z",
    });
    await repository.saveScenario(scenarioFixture("Retained"));
    repository.failSaves = true;
    render(
      <PersistenceProvider repository={repository}>
        <Consumer />
      </PersistenceProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("scenario-count").textContent).toBe("1"),
    );
    expect(screen.getAllByRole("status").at(-1)?.textContent).toBe(
      "Local library ready with 1 scenario and 0 runs.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() =>
      expect(
        screen.getAllByText(/does not have enough local storage/i).length,
      ).toBeGreaterThan(0),
    );
    expect(screen.getByTestId("scenario-count").textContent).toBe("1");
  });

  it("closes a repository connection when the provider unmounts", async () => {
    const repository = new ClosableMemoryRepository();
    const rendered = render(
      <PersistenceProvider repository={repository}>
        <Consumer />
      </PersistenceProvider>,
    );
    await waitFor(() => expect(screen.getByText("available")).toBeTruthy());
    rendered.unmount();
    expect(repository.closeCount).toBe(1);
  });
});
