// Remakes the browser-printed sample documents in parity/pdf (an invented person). Run `python tools/export_engine.py` after.
import { chromium } from '@playwright/test'

const style = '<meta charset=utf-8><style>body{font:11pt Calibri,Arial;margin:30px}h1{margin:0}h2{font-size:13pt;border-bottom:1px solid #888;'
  + 'margin:14px 0 4px}p{margin:3px 0}ul{margin:2px 0}</style>'
const pages = {
  'resume-printed': `<h1>Sam Sample</h1><p>sam@example.com · Exampletown</p>
<h2>Summary</h2><p>Final-year computer science student who enjoys building useful software.</p>
<h2>Projects</h2>
<p><b>Expense Tracker</b> | React, FastAPI, SQLite</p><ul><li>Built a budgeting app with charts and monthly limits</li><li>Wrote unit tests for the API</li></ul>
<p><b>Traffic Sign Classifier</b></p><ul><li>Trained a small PyTorch model on public images and measured its accuracy</li></ul>
<p>Campus Map – shortest walking routes between buildings</p>
<h2>Skills</h2><p>Python, TypeScript, C, C++, SQL, Docker, Git, Machine Learning, REST</p>
<h2>Education</h2><p>B.Tech in Computer Science, 2023–2027</p>`,
  'jd-printed': `<h1>Junior Backend Engineer</h1><p>You will join a small team that runs our booking service.</p>
<h2>What we ask</h2><ul><li>2+ years with Python or Java</li><li>Knowledge of PostgreSQL and Redis</li>
<li>Ability to explain technical decisions clearly</li><li>Familiarity with Docker and CI/CD</li></ul>
<p>Benefits include a learning budget and flexible hours.</p>`,
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge' })
const page = await browser.newPage()
for (const [name, html] of Object.entries(pages)) {
  await page.setContent(style + html)
  await page.pdf({ path: `parity/pdf/${name}.pdf`, format: 'A4' })
}
await browser.close()
