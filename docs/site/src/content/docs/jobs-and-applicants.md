---
title: Jobs and applicants
description: Screening questions on the apply form, holding a rejection email back, and extra time on the quiz for a candidate who asks for it.
sidebar: { order: 1 }
---

Three things a recruiter sets on a job or an applicant that change what the candidate sees. None of them moves a stage or touches a score on its own. The API shapes for each are on [API and embed widget](/api-embed/#admin-api).

## Screening questions

A job can ask a few plain questions on the apply form, below the CV: yes/no, single choice, short text, or an acknowledgment the candidate has to tick. Yes/no and single choice questions may carry a preferred answer. The recruiter sees every answer on the applicant with a mark where it differs from the preferred one, the list shows an "N mismatches" chip and offers a Screening filter.

<figure class="doc-shot">
  <a class="dark:sl-hidden" href="/screenshots/jobs-screening-answers-light.webp"><img src="/screenshots/jobs-screening-answers-light.webp" width="1440" height="477" loading="lazy" decoding="async" alt="Screening answers on an applicant. The work permit question was answered No and is marked Mismatch, Preferred: Yes; the header shows a 1 mismatch chip. The other two answers carry no mark." /></a>
  <a class="light:sl-hidden" href="/screenshots/jobs-screening-answers-dark.webp"><img src="/screenshots/jobs-screening-answers-dark.webp" width="1440" height="477" loading="lazy" decoding="async" alt="Screening answers on an applicant. The work permit question was answered No and is marked Mismatch, Preferred: Yes; the header shows a 1 mismatch chip. The other two answers carry no mark." /></a>
  <figcaption>Screening answers on an applicant. Only the answer that differs from the preferred one is marked.</figcaption>
</figure>

Nothing else happens: no answer ever moves a stage, sends an email or touches the quiz score. Admins keep a default set under Settings, Hiring; every new job starts with a copy of it and edits it freely.

The stored answers keep a snapshot of the question as it was asked, so editing a question later applies to future applicants only. The fields, the apply payload and the filters are in [Screening questions on the API](/api-embed/#screening-questions).

## Rejection emails: send later

A rejection email can be held back instead of going out at once, so a rejection does not land minutes after the interview. When you reject with an email, the dialog asks When: Send now, Tomorrow morning (09:00 your time) or In 3 days.

While the mail is scheduled the candidate's status page keeps showing the previous stage, and if the candidate withdraws in that window the mail is cancelled. Moving the candidate out of rejected cancels it too. The stage itself changes immediately for the team; only the mail waits. The public demo shows nothing here because it sends no mail.

The parameters, the cancel route and the rules for mailing a rejected row again are in [Candidate emails: send later on the API](/api-embed/#candidate-emails-send-later).

## Extra time on the quiz

A timed quiz measures reading speed as well as knowledge. When a candidate asks for extended time as an accommodation (a screen reader, dyslexia, a motor impairment), an admin opens the applicant's integrity review page and sets Extra time to 1.5x or 2x per question.

If the candidate has not started yet, the same quiz and link stay valid and the invite is sent again with the new timing. If they already started, finished or let the link expire, a fresh quiz is issued with the multiplier and the previous attempt is kept as history, exactly like the integrity re-invite. Later re-issues keep the grant.

The grant is recorded on the attempt with who set it and when, shows as a chip on the review page and as a column in the export, and never changes scoring or integrity flags. The candidate simply sees the longer limit on the intro screen and in the email. Setting Extra time back to None removes it.

The route is in [Extra time on the API](/api-embed/#extra-time-on-the-quiz).
