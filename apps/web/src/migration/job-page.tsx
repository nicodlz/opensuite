import * as React from "react";
import { Link, useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Icon } from "../ui/icons.tsx";
import { CalendarActions } from "./calendar-actions.tsx";
import { useCalendarRunner } from "./calendar-runner.ts";
import { calendarLimits, translateLimits } from "./limits.ts";
import { MigrationLayout } from "./layout.tsx";
import { MailActions } from "./mail-actions.tsx";
import {
  calendarPhase,
  calendarRows,
  calendarTally,
  credentialState,
  mailPhase,
  mailRows,
  mailTally,
  outcomeSentence,
  phaseLabels,
  type Phase,
  type ReportRow,
  type Tally,
} from "./model.ts";
import {
  CountList,
  ProblemNotice,
  ProgressBar,
  StatusBadge,
} from "./parts.tsx";
import { useCalendarJob, useMailJob } from "./queries.ts";
import { DownloadReport, ReportTable } from "./report.tsx";

type Loaded = {
  title: string;
  phase: Phase;
  tally: Tally;
  unit: "message" | "event";
  rows: ReportRow[];
  error: string | null;
  limitations: readonly string[];
  actions: ReactNode;
  credential?: string | undefined;
  note?: string | undefined;
};
type Query = {
  isError: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
};

function Counts({ tally }: { tally: Tally }) {
  return (
    <CountList
      label="Décompte"
      entries={[
        ["importés", tally.imported],
        ["ignorés car déjà présents", tally.skipped],
        ["incertains", tally.uncertain],
        ["en échec", tally.failed],
        ["restants", tally.remaining],
      ]}
    />
  );
}

/** Progress, outcome, actions and report of one migration. */
function JobFrame({
  jobId,
  query,
  loaded,
  fallbackTitle,
}: {
  jobId: string;
  query: Query;
  loaded: Loaded | undefined;
  fallbackTitle: string;
}) {
  const title = loaded?.title ?? fallbackTitle;
  return (
    <MigrationLayout
      title={title}
      heading={title}
      subtitle="La progression est conservée sur le serveur : vous pouvez quitter cette page et revenir plus tard."
    >
      <Link to="/settings/migration" className="migration-back">
        <Icon name="back" /> Toutes les migrations
      </Link>
      {query.isError && (
        <ProblemNotice
          error={query.error}
          context="load"
          onRetry={() => void query.refetch()}
        />
      )}
      {!loaded && !query.isError && <p>Chargement de la migration…</p>}
      {loaded && <JobDetails jobId={jobId} loaded={loaded} />}
    </MigrationLayout>
  );
}

function JobDetails({ jobId, loaded }: { jobId: string; loaded: Loaded }) {
  const { phase, tally, unit, rows } = loaded;
  return (
    <>
      <section className="dependency-card migration-status" aria-label="État">
        <output className="migration-status-head">
          <StatusBadge phase={phase} />
        </output>
        <p>{outcomeSentence(phase, tally, unit)}</p>
        {phase !== "preview" && (
          <ProgressBar
            label="Progression"
            done={tally.total - tally.remaining}
            total={tally.total}
          />
        )}
        <Counts tally={tally} />
        {loaded.note && <p className="migration-note">{loaded.note}</p>}
        {loaded.error && (
          <p className="migration-problem" role="alert">
            {loaded.error}
          </p>
        )}
        {loaded.actions}
      </section>
      {loaded.credential && (
        <section className="dependency-card" aria-labelledby="credential">
          <h2 id="credential">Mot de passe de la source</h2>
          <p>{loaded.credential}</p>
          <p className="migration-muted">
            Supprimez le mot de passe d’application chez votre fournisseur dès que vous n’en avez plus besoin.
          </p>
        </section>
      )}
      <section className="migration-section" aria-labelledby="report">
        <div className="migration-report-head">
          <h2 id="report">Rapport</h2>
          <DownloadReport
            fileName={`migration-${jobId}.csv`}
            heading={[
              ["Migration", loaded.title],
              ["État", phaseLabels[phase]],
              ["Résumé", outcomeSentence(phase, tally, unit)],
            ]}
            rows={rows}
          />
        </div>
        <ReportTable rows={rows} label={`Rapport : ${loaded.title}`} />
      </section>
      <details className="migration-limits-details">
        <summary>Limites de cette migration</summary>
        <ul className="migration-limits">
          {loaded.limitations.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </details>
    </>
  );
}

function MailJob({ kind, jobId }: { kind: "mail" | "direct"; jobId: string }) {
  const query = useMailJob(kind, jobId);
  const report = query.data;
  const direct = report && "source" in report ? report : undefined;
  const title =
    kind === "mail"
      ? "Importation d’une archive de messagerie"
      : direct?.source === "gmail"
        ? "Importation Gmail"
        : "Importation IMAP";
  const loaded: Loaded | undefined = report && {
    title,
    phase: mailPhase(report),
    tally: mailTally(report),
    unit: "message",
    rows: mailRows(report),
    error: report.error,
    limitations: translateLimits(report.limitations),
    actions: <MailActions kind={kind} report={report} />,
    credential: direct && credentialState(direct),
    note:
      direct && !direct.inventoryReady && !report.error
        ? "Connexion à la source et inventaire de ses messages…"
        : undefined,
  };
  return (
    <JobFrame
      jobId={jobId}
      query={query}
      loaded={loaded}
      fallbackTitle={kind === "mail" ? "Importation d’une archive de messagerie" : "Importation d’e-mails"}
    />
  );
}

function CalendarJob({ jobId }: { jobId: string }) {
  const query = useCalendarJob(jobId);
  const runner = useCalendarRunner(jobId);
  const job = query.data;
  const loaded: Loaded | undefined = job && {
    title: "Importation d’agenda",
    phase: runner.running ? "running" : calendarPhase(job),
    tally: calendarTally(job),
    unit: "event",
    rows: calendarRows(job),
    error: null,
    limitations: [
      ...calendarLimits,
      "Les événements déjà présents sont reconnus grâce à leur identifiant et ignorés ; les événements en conflit ou non valides ne sont pas importés.",
    ],
    actions: <CalendarActions job={job} runner={runner} />,
  };
  return (
    <JobFrame
      jobId={jobId}
      query={query}
      loaded={loaded}
      fallbackTitle="Importation d’agenda"
    />
  );
}

const kinds = ["mail", "direct", "calendar"] as const;
/** One migration, addressed by its kind and identifier in the URL. */
export function MigrationJobPage() {
  const params = useParams({ strict: false });
  const kind = kinds.find((item) => item === params.kind);
  const jobId = params.jobId ?? "";
  // Keyed by job, so another job never reuses this one's state.
  if (kind === "calendar") return <CalendarJob key={jobId} jobId={jobId} />;
  if (kind)
    return <MailJob key={`${kind}-${jobId}`} kind={kind} jobId={jobId} />;
  return (
    <MigrationLayout
      title="Migration"
      heading="Migration introuvable"
      subtitle="Cette adresse ne correspond à aucune migration."
    >
      <Link to="/settings/migration">Toutes les migrations</Link>
    </MigrationLayout>
  );
}
