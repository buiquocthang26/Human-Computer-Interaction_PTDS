# PTDS hi-fi prototype (lab) — Questions + Upload

No dependencies. Needs **Node.js 18+**.

> **Important:** Do **not** use VS Code **Live Server** to run this app. The prototype requires the Node backend (`server.js`) to handle uploads and grading.

## How to Run

1. Open the project in VS Code.
2. Open the integrated terminal (``Ctrl + ` ``).
3. Make sure your terminal is inside the project folder containing `server.js` (e.g., `ptds-hifi/`). If your terminal opens in `public/` or another subfolder, navigate to the root folder first:
   ```bash
   cd ..
   ```
   *(If you are already in `ptds-hifi/`, you can skip `cd ..`.)*
4. Start the server:
   ```bash
   node server.js
   ```
5. Open your browser and go to: **http://localhost:3000**

## Try the Three Steps

1. Open **Questions**: only the headers (Question / Label / Count) show — nothing graded yet.
2. Open **Upload** and drop the `sample-exams/` folder (35 students) or choose files / a folder.
   - *Note:* The `sample-exams/` folder can be stored **anywhere** on your computer (Desktop, Downloads, etc.). You do not need to put it inside the project folder.
3. Press **Start grading**: results are written to `data/results.csv`, and **Questions** reads that file.

`Home → Reset demo data` clears uploads and results so you can repeat step 1.

## Exam Format (Same for Every File)

- One CSV per student, named after them (e.g., `Student01.csv`), header `question,answer`, 35 rows, answers `A`–`D`.
- The class roster is `data/class.json` (35 students); the answer key and labels are `data/questions.json`.
- Run `npm run sample` (from the `ptds-hifi/` folder) to regenerate the sample exams.