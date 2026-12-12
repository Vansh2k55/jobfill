# JobFill: autofill for job applications (Chrome MV3)

Save your profile once, then fill Workday, Greenhouse and other application forms with one click. Repeated
sections are supported: degrees and internships are filled one by one, and the extension clicks **Add Another**
when it needs another block. Everything runs locally. There is no backend, no AI API and no paid service.

## Build and load

```bash
npm install
npm run build          # produces dist/
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the
**`dist`** folder.

## Try it on the local test forms

```bash
npm run build:forms
npm run serve:forms    # http://localhost:5174/
```

1. Click the JobFill toolbar icon and choose **My Profile**. Use **Import JSON** to load
   `test-forms/sample-profile.json` (1 degree, 3 internships, saved answers), then click **Save**.
2. Open http://localhost:5174/workday.html and click **Fill this page** in the popup.
   Step 1 leaves "Phone Device Type" and the "previously worked here" question for you. Answer them and click
   **Save and Continue**, then fill the **My Experience** step.
3. Turn on **Automatically fill on this site** to have each new step filled as it appears.
4. Other forms to try: http://localhost:5174/greenhouse.html, and http://localhost:5174/workday.html?resumeParsed=1,
   which starts with experience blocks pre-created by résumé parsing.

## Test

```bash
npm test   # typecheck, build, build test forms, unit + browser tests
```

The browser tests use any installed Chromium: Playwright's cache, Chrome, or Edge. To pick one explicitly,
set `CHROME_PATH`.

## How it behaves

- **Your values win.** A field that already has a value is never overwritten. If you edit or clear a field
  after autofill, the extension leaves it alone for the rest of that page, even after the site re-renders it.
- **No duplicates.** Each existing experience or education block is first matched to a profile entry by
  company or school. Empty blocks are filled next, and new blocks are added only for entries that are still
  missing. Blocks that aren't in your profile, such as junk from résumé parsing, are left alone and flagged.
- **Never invented.** Missing profile data, unmatched dropdown options, consent boxes, EEO questions, file
  uploads and unknown questions all go to the "Needs your attention" list. Click an item to jump to the field.
- **Work authorization and sponsorship.** A saved answer is used only when the question category, the country
  and the wording all match what you saved. Negations such as "without sponsorship" must match too. Anything
  else is flagged.
- **Navigation stays with you.** Next, Review and Submit are never clicked.

## Permissions

`storage`, `activeTab` and `scripting`. No site access is granted at install. Clicking **Fill this page** uses
`activeTab`. Turning on auto-fill asks for access to that one site, and turning it off removes that access.

## Layout

```
src/content/engine/   shared logic: labels, section detection, field matching, fillers, saved answers, repeated sections
src/content/adapters/ Workday, Greenhouse and generic adapters (detection, block roots, Add buttons)
src/popup, src/options popup and profile page
test-forms/           simulated Workday (multi-step) and Greenhouse forms, written in React
tests/unit, tests/e2e  matching unit tests; browser tests on the forms and on the unpacked extension
```
