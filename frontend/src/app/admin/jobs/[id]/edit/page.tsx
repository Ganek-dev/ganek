"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { JobForm } from "@/components/JobForm";
import { StatusPill } from "@/components/JobStatus";
import { JobStatusCard } from "@/components/JobStatusCard";
import { api, companyApi, type CompanySummary, type JobOut } from "@/lib/api";
import { careersUrl } from "@/lib/careers";

export default function EditJobPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [job, setJob] = useState<JobOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  // for "Reset to company defaults" in the screening editor and the public
  // link of a live job in the status card; a failed fetch only hides both
  const [company, setCompany] = useState<CompanySummary | null>(null);
  useEffect(() => {
    companyApi
      .summary()
      .then(setCompany)
      .catch(() => setCompany(null));
  }, []);
  const defaults = company?.screening_questions;

  const reload = useCallback(() => {
    api.jobs
      .get(params.id)
      .then(setJob)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load job"),
      );
  }, [params.id]);

  useEffect(reload, [reload]);

  if (error && !job) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {error}
      </p>
    );
  }
  if (!job) {
    return (
      <section aria-busy="true" className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded-sm bg-muted-fill" />
        <div className="h-96 animate-pulse rounded-lg bg-muted-fill" />
      </section>
    );
  }

  // the overview builds the same URL for its Share card
  const publicUrl = company
    ? `${careersUrl(company.mode, company.slug, company.careers_domain)}/jobs/${job.slug}`
    : null;

  return (
    <section className="space-y-5">
      <div>
        <p className="font-mono text-[11.5px] text-g500">
          <Link href="/admin/jobs" className="hover:text-accent-text">
            Jobs
          </Link>{" "}
          /{" "}
          <Link href={`/admin/jobs/${job.id}`} className="hover:text-accent-text">
            {job.slug}
          </Link>{" "}
          / edit
        </p>
        <div className="mt-1.5 flex items-center gap-2.5">
          <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
            {job.title}
          </h1>
          <StatusPill status={job.status} />
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      <JobForm
        initial={job}
        defaultScreening={defaults}
        submitLabel="Save changes"
        onSubmit={async (values) => {
          await api.jobs.update(job.id, values);
          router.push(`/admin/jobs/${job.id}`);
        }}
        cancelHref={`/admin/jobs/${job.id}`}
        rail={({ dirty }) => (
          <JobStatusCard
            job={job}
            unsaved={dirty}
            publicUrl={publicUrl}
            onError={setError}
            onChanged={reload}
          />
        )}
      />
    </section>
  );
}
