# PTDS hi-fi prototype (lab) — Questions + Upload

No dependencies. Needs Node 18+.

    node server.js        # then open http://localhost:3000

## Try the three steps
1. Open **Questions**: only the headers (Question / Label / Count) show — nothing graded yet.
2. Open **Upload** and drop the `sample-exams/` folder (35 students) or choose files / a folder.
3. Press **Start grading**: results are written to `data/results.csv`, and **Questions** reads that file.

`Home → Reset demo data` clears uploads and results so you can repeat step 1.

## Exam format (same for every file)
One CSV per student, named after them (`Student01.csv`), header `question,answer`, 35 rows, answers A–D.
The class roster is `data/class.json` (35 students); the answer key and labels are `data/questions.json`.
`npm run sample` regenerates the sample exams.
