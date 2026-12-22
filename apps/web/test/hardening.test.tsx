import { fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ApplicationError from "../src/app/error";
import GlobalError from "../src/app/global-error";
import NotFound, { metadata as notFoundMetadata } from "../src/app/not-found";
import { metadata as runMetadata } from "../src/app/runs/[runRecordId]/page";
import { SiteNavigation } from "../src/components/site-navigation";
import {
  APPLICATION_VERSION,
  ENGINE_RELEASE_VERSION,
} from "../src/config/release";
import {
  canonicalUrl,
  getAppUrl,
  parseAppUrl,
  readLocalRecordId,
} from "../src/config/site-url";
import rootPackage from "../../../package.json";
import webPackage from "../package.json";
import {
  buildSecurityHeaders,
  contentSecurityPolicy,
} from "../security-headers";
import {
  SCREENSHOT_CLOCK_ISO,
  SCREENSHOT_SCENARIO_NAME,
  SCREENSHOT_VIEWPORTS,
} from "../screenshots/fixture";

describe("release hardening", () => {
  it("validates and normalises canonical application URLs", () => {
    expect(parseAppUrl(undefined)).toBeNull();
    expect(parseAppUrl("ftp://example.com")).toBeNull();
    expect(parseAppUrl("https://user:secret@example.com")).toBeNull();
    expect(parseAppUrl("not a URL")).toBeNull();
    expect(parseAppUrl("https://queueforge.example/app")).toBeNull();
    expect(parseAppUrl("https://queueforge.example/?preview=1")).toBeNull();
    expect(parseAppUrl("https://queueforge.example/#release")).toBeNull();
    expect(parseAppUrl("https://queueforge.example")?.toString()).toBe(
      "https://queueforge.example/",
    );
    expect(getAppUrl(undefined).toString()).toBe("http://localhost:3000/");
    expect(
      getAppUrl(
        undefined,
        "queueforge.vercel.app",
        "preview.vercel.app",
      ).toString(),
    ).toBe("https://queueforge.vercel.app/");
    expect(
      getAppUrl("invalid", undefined, "preview-123.vercel.app").toString(),
    ).toBe("https://preview-123.vercel.app/");
    expect(canonicalUrl("/compare", "https://queueforge.example/")).toBe(
      "https://queueforge.example/compare",
    );
  });

  it("accepts only one bounded local-record identifier", () => {
    expect(readLocalRecordId("record-a:1")).toBe("record-a:1");
    expect(readLocalRecordId("")).toBeNull();
    expect(readLocalRecordId("contains a space")).toBeNull();
    expect(readLocalRecordId(["record-a"])).toBeNull();
    expect(readLocalRecordId("x".repeat(129))).toBeNull();
  });

  it("provides compatible security headers and production-only HSTS", () => {
    for (const allowLocalService of [true, false]) {
      const policy = contentSecurityPolicy(allowLocalService);
      expect(policy).toContain("worker-src 'self' blob:");
      expect(policy).not.toContain("'unsafe-eval'");
      expect(policy.includes("http://127.0.0.1:*")).toBe(allowLocalService);
    }
    expect(
      buildSecurityHeaders("preview").some(
        (header) => header.key === "Strict-Transport-Security",
      ),
    ).toBe(false);
    expect(
      buildSecurityHeaders("production").find(
        (header) => header.key === "Strict-Transport-Security",
      )?.value,
    ).toContain("max-age=63072000");
  });

  it("marks local run details and unknown routes as non-indexable", () => {
    expect(runMetadata.robots).toMatchObject({
      index: false,
      follow: false,
    });
    expect(notFoundMetadata.robots).toMatchObject({
      index: false,
      follow: true,
    });
  });

  it("renders branded recovery, not-found, and application version UI", () => {
    const reset = vi.fn();
    const rendered = render(
      <ApplicationError error={new Error("hidden detail")} reset={reset} />,
    );
    expect(
      screen.getByRole("heading", {
        name: "QueueForge hit a recoverable application error.",
      }),
    ).toBeTruthy();
    expect(screen.queryByText("hidden detail")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
    rendered.unmount();

    const notFound = render(<NotFound />);
    expect(
      screen.getByRole("heading", {
        name: "This queue has no destination.",
      }),
    ).toBeTruthy();
    notFound.unmount();

    render(<SiteNavigation />);
    expect(
      screen.getByRole("navigation", { name: "Primary navigation" }),
    ).toBeTruthy();
    expect(APPLICATION_VERSION).toBe(webPackage.version);
    expect(APPLICATION_VERSION).toBe(rootPackage.version);
    expect(ENGINE_RELEASE_VERSION).toBe("1.0.1");
  });

  it("renders a complete global fallback without exposing exception details", () => {
    const markup = renderToStaticMarkup(
      <GlobalError error={new Error("private fatal detail")} reset={vi.fn()} />,
    );
    expect(markup).toContain("<html");
    expect(markup).toContain("QueueForge could not start safely.");
    expect(markup).toContain("Try again");
    expect(markup).not.toContain("private fatal detail");
  });

  it("keeps the screenshot fixture explicit and stable", () => {
    expect(SCREENSHOT_CLOCK_ISO).toBe("2026-08-01T10:00:00.000Z");
    expect(SCREENSHOT_SCENARIO_NAME).toBe("Release Candidate Lunch");
    expect(SCREENSHOT_VIEWPORTS).toEqual({
      desktop: { width: 1440, height: 900 },
      mobile: { width: 390, height: 844 },
    });
    expect(Object.isFrozen(SCREENSHOT_VIEWPORTS.desktop)).toBe(true);
  });
});
