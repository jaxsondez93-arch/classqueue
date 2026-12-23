# ClassQueue

A read-only Alpine Skyward Chrome extension. From the Grades page it imports the latest available report for each class shown for the selected student. The Rust/nsh board shows reported grades, due dates, and earned/possible points where Skyward provides them. It does not sign into Skyward, submit work, or upload student records.

## Try it in desktop Chrome

Open ClassQueue and choose **Try demo** to explore seven fictional classes without signing in. With a saved report, **Try demo** is in **Settings and help** (the three-dot menu). Demo changes reset on reload or exit and never affect your saved report, checklist, or goals.

1. [Download classqueue.zip](https://github.com/casonadams/classqueue/releases/latest/download/classqueue.zip) and extract it to a folder you will keep. Do not use GitHub's source code ZIP.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the extracted folder containing `manifest.json`.
3. Sign into Alpine Skyward yourself. Select the student and open **Grading**. Stay on the class list; there is no need to open a class.
4. Pin **ClassQueue** from Chrome's puzzle-piece menu so you can see the green **SYNC** badge on Skyward Grades. Click it to open the side panel and sync. Leave the Grades tab open. ClassQueue reads reports in a temporary desktop-width view on the same Skyward page, then removes it.
5. Use **Sync** at the top of the sidebar to refresh while Grades is open. The sidebar shows which class it’s reading. Choose **Cancel sync** to keep your last saved grades. **Open Skyward** brings you back to Skyward and **Find Grades** looks for your Grades tab or the Grading link. If neither is available, go to Home, then Grading. If a class times out, the sidebar lists what didn't update. Classes that still show saved scores are marked **Older report** until they sync again. **Retry** reads only the missed classes unless the class list has changed or the last full sync couldn't read any reports. To refresh everything instead, choose **Sync all classes** in the three-dot menu.
6. Start from **My queue** or choose **Classes** to focus on one subject. The class chooser counts assignments marked missing in the saved report, excluding work you’ve marked **Turned In** in ClassQueue. **Do Next** puts missing work before unscored work. Within each group, the earliest known due dates come first; work without a complete, recognizable date comes last. Choose **Show missing only** to hide unscored work, and **Show all work** to bring it back. ClassQueue remembers your class choice in this browser. Checklist moves on different assignments won’t overwrite each other when two windows are open. Reopen the side panel to see moves made in another window. Open **Review graded work** above the queue to see posted scores, including zeros, or search by assignment title. **Sort by points lost** puts the biggest raw point gaps first, with unknown totals last. It does not account for category weights. **Back to work queue** returns to the lane you were using. Use **Details** on an assignment to see its category, score percentage, and any letter grade, attempts, or additional score text Skyward shows. **Missing** and **Absent** reflect Skyward's labels, not your local checklist.
7. In one class, open **Grade plan**, enter your teacher's cutoff in **My goal (%)** and click **Save goal**. Save a blank field to remove the goal. Goals stay in this browser and are removed by **Clear saved report** in the three-dot menu.
8. Open **Grade breakdown** for earned and possible points and the percentage in each category. When Skyward supplies an adjusted weight, the breakdown uses it to show how many percentage points that category contributes to the class grade. The plan estimates the fewest full-credit assignments and the test/quiz average for the work shown, not future assignments or guaranteed late credit. Check its assumptions before deciding what to do. Use **Try a manual scenario** if you know more than Skyward shows.

The board stores the latest sync in extension-local storage, not Chrome Sync. Clicking ClassQueue outside Skyward opens the last saved board. A failed or interrupted sync preserves it; return to Grades and choose **Retry**. The extension does not store Skyward passwords, cookies, account identifiers, or the signed-in URL. On a shared browser, wait for any sync to finish, then use **Clear saved report** before handing it to someone else. School-managed Chrome needs the administrator to approve installation.

To update, replace the files in that same folder with the latest ZIP contents and click **Reload** on ClassQueue in `chrome://extensions`. Unpacked extensions do not update automatically.

## Build from source

Run `mise trust`, `mise install`, and `mise run extension`. Load `dist/ClassQueue` in Chrome. Building needs Rust's `wasm32-unknown-unknown` target, a wasm-capable `clang` and `llvm-ar`, and Node.js. On macOS, Homebrew `llvm` provides both LLVM tools.

To build without installing tools locally, open your fork’s **Actions → ClassQueue → Run workflow**. Choose a branch and run it. When it succeeds, download the **classqueue-build** artifact and extract the `classqueue.zip` inside. This builds an installable ZIP without creating a release or publishing to the Chrome Web Store.

After building locally, run `npm ci`, `npx playwright install --no-shell chromium`, and `npm run test:browser` to check the unpacked extension in a disposable Chromium profile using synthetic reports.

## Release

`mise run check` runs Rust formatting, lint and tests. Merge a Release Please PR to tag the release and attach `classqueue.zip` to the GitHub release. Enable **Allow GitHub Actions to create and approve pull requests** for the repository. The ZIP's version comes from `Cargo.toml`.

Web Store publishing is disabled until `CWS_PUBLISH` is set to `true` as a **repository** Actions variable. First [create the listing and upload the initial version in the dashboard](https://developer.chrome.com/docs/webstore/using-api). Use its intended visibility before automating updates. Link a [publisher service account](https://developer.chrome.com/docs/webstore/service-accounts), enable the Chrome Web Store API, and configure Google [Workload Identity Federation](https://github.com/google-github-actions/auth#preferred-direct-workload-identity-federation) with service-account impersonation restricted to this repository's `main` branch.

Set these Actions variables in the `chrome-web-store` environment:

- `CWS_WORKLOAD_IDENTITY_PROVIDER`: full provider resource name.
- `CWS_SERVICE_ACCOUNT`: linked service account email.
- `CWS_PUBLISHER_ID` and `CWS_ITEM_ID`: values from the Web Store dashboard.

The release workflow uses a short-lived token and submits the ZIP for Google review. Google publishes it after approval, using the listing's existing visibility. The workflow does not create the listing, bypass review, or authorize installation on managed devices.
