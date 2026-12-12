---
title: Run a hiring round
description: The core loop for a hiring lead. Create a job and its quiz, read a candidate's quiz result and integrity flags, and schedule interviews.
sidebar: { order: -1 }
---

The main workflow, one task per section: publish a job with a skills quiz, read what a candidate did in it, then invite the people you want to meet. Menu paths are written as the sidebar names them, separated by commas: Jobs, Create job means the Jobs page, then the Create job button.

## Create a job and its quiz

1. Open Jobs, Create job. Fill in the title (required), location, remote policy, employment type and the description. The Tags field matters for the quiz: by default the quiz draws questions that carry the job's tags.
2. In the Skills assessment card, leave the switch on. Candidates take the quiz right after applying, with one attempt and a timer on each question. Switch it off to accept CV-only applications for the role.
3. Choose where the questions come from:
   - **Pick questions by tags (default).** Set Questions to how many to serve (1 to 20, 6 by default). Question tags replaces the job tags for the quiz only; leave it empty to use the job tags. Difficulty is a level from 1 basic to 5 expert: keep All levels or pick the levels you want. Under the chips the form counts how many questions in the bank match, and warns when none do, since no quiz would be served.
   - **Use a questionnaire.** Pick a fixed list you built under Questionnaires. The card then shows its question count, its mix of easy, medium and hard questions and roughly how long it takes.
4. Set Time per question: 20s, 25s, 30s, 45s or 60s for every question, or the bank default of each question. The server owns the timer: the limit is fixed when the candidate starts, and the clock in the browser is only a display.
5. Optionally set a Score line, from 0 to 100 percent. It is your own reference for this job, drawn as a marker beside each quiz score. Nothing is filtered, sorted or rejected on it. Leave it empty for no line.
6. Save with Create job. A new job starts as a draft. Publish it from the job's row menu on the Jobs page (Publish), and it appears on your careers page.

The questions themselves live in the open question bank; [Question packs](/question-packs/) covers how they are written. Screening questions on the apply form and the scorecard for the team are on the same form and are covered in [Jobs and applicants](/jobs-and-applicants/#screening-questions) and [Scorecards](/scorecards/).

## Read a quiz result

Open Applicants and select a candidate. The panel shows the evidence first:

- **Score.** The percentage of correct answers and "N of M correct", with a strip of correct, wrong and timed-out questions. When the job has a score line, a marker says where the score sits, for example "below your 70% line". The line is visual only: Ganek never moves a stage, sends an email or rejects anyone because of a score. A person makes every decision.
- **Answers.** Each question with the candidate's answer, whether it was right and how long it took.
- **Integrity.** A flag count and one line per flag. The browser records three kinds of signal during the quiz: the quiz window losing focus, paste events, and the window being resized. That is all it records. A flag is something for a person to look at, not a verdict: a notification, a second monitor or a screen reader can raise one too. "No integrity events detected during the quiz" means none of the three happened.

Select Review next to the flag count to open the integrity review page. It lists each flag with what was recorded, the common innocent causes and what you can check, plus the session timeline per question. Then pick one of the two decisions:

- **Mark reviewed - no concern** records that you looked at the flags and found nothing to act on, with an optional note. Reopen review undoes it.
- **Invalidate & re-invite** stops the attempt from counting and keeps it in the history. The candidate gets an email with a fresh quiz.

If a candidate's link expired before they took the quiz, the panel says they asked for a new one, and you re-issue it from the same review page. Extra time as an accommodation is set there too, see [Extra time on the quiz](/jobs-and-applicants/#extra-time-on-the-quiz). To reject, go back to the applicant panel; rejection emails can be held back, see [Rejection emails](/jobs-and-applicants/#rejection-emails-send-later).

## Interviews

Before the first invite, each interviewer sets their weekly availability on their Account page (Settings, Account). The invite offers only times inside it.

1. In the applicant panel, find the Interview section and select Schedule interview.
2. Pick the Interviewer, a Duration (15, 30, 45 or 60 minutes) and Where the interview happens (a Teams or Zoom link, or a room). What to expect is shown to the candidate.
3. The dialog says how many open times the interviewer has in the next 2 weeks. When there are none, ask them to widen their availability first.
4. Select Send invite. The candidate gets an email with a link to pick one of the open times. The panel shows "Awaiting candidate" until they do.

The candidate sees the times in their own browser's time zone, with a note on the interviewer's city and the time difference when the two differ, and their emails use that zone too. When they confirm, both of you get an email with a calendar invite (an .ics file), and the candidate can download it again from their booking page. Until the interview starts they can reschedule or cancel from that page, and you can cancel from the panel with Cancel interview.

Once an interview is over, the Interview section offers the next round: Schedule round 2, and so on. Earlier rounds stay listed with their date, duration and interviewer. After a candidate is hired, no new round is offered.
