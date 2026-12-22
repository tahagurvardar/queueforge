import { SERIAL_TEMPLATES } from "@queueforge/sim-core";
import type { ReactNode } from "react";

import { Actions, ButtonLink } from "@/components/kit";
import { LiveLine } from "@/features/home/live-line";
import { LiveProof } from "@/features/home/live-proof";
import styles from "@/features/home/home.module.css";

export default function HomePage(): ReactNode {
  return (
    <main>
      <div className={styles.hero}>
        <div className={styles.inner}>
          <header className={styles.lead}>
            <h1>See where the queue forms. Then test the fix.</h1>
            <div>
              <p>
                QueueForge simulates work that passes through a line of stages:
                orders, tickets, parts or jobs. Change the servers or the queue
                rule, and find out whether it helps or whether you were lucky.
              </p>
              <Actions>
                <ButtonLink href="/simulate" variant="primary">
                  Open studio
                </ButtonLink>
                <ButtonLink href="/experiments/new">New experiment</ButtonLink>
              </Actions>
            </div>
          </header>
          <LiveLine />
        </div>
      </div>
      <div className={styles.inner}>
        <section className={styles.block}>
          <h2>One run can mislead you</h2>
          <p>
            Luck decides who arrives when. QueueForge repeats every variant with
            many seeds, gives all variants the same arrivals, and shows how sure
            the difference is. This experiment runs on your computer as you
            read.
          </p>
          <LiveProof />
        </section>
        <section className={styles.block}>
          <h2>Start from a line you know</h2>
          <p>
            Each template is a complete scenario with made-up numbers. Replace
            them with your own in the scenario builder.
          </p>
          <ul className={styles.templates}>
            {SERIAL_TEMPLATES.map(({ id, name, summary, scenario }) => (
              <li key={id}>
                <strong>{name}</strong>
                <div>
                  <p>{summary}</p>
                  <p>{scenario.stages.map((stage) => stage.name).join(", ")}</p>
                </div>
                <ButtonLink
                  aria-label={`Open ${name.toLowerCase()} in the studio`}
                  href={`/simulate?template=${id}`}
                  prefetch={false}
                >
                  Open in studio
                </ButtonLink>
              </li>
            ))}
          </ul>
        </section>
        <section className={styles.block}>
          <h2>What you can rely on</h2>
          <dl className={styles.trust}>
            <div>
              <dt>The same input gives the same result</dt>
              <dd>
                Every run has a digest of all its events. The browser and the
                server compute the same one from the same scenario and seed.
              </dd>
            </div>
            <div>
              <dt>Unclear results are called unclear</dt>
              <dd>
                When the interval includes zero, QueueForge says that it cannot
                tell, and does not pick a winner.
              </dd>
            </div>
            <div>
              <dt>Your data stays on your computer</dt>
              <dd>
                There is no account and no upload. An optional local service
                keeps long experiments running and repeats them after a crash.
              </dd>
            </div>
            <div>
              <dt>It is a model, not a forecast</dt>
              <dd>
                All demand is synthetic. Stages follow each other in one line,
                without breaks, shifts or rework, so real operations will
                differ.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
  );
}
