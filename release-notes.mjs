// Entries are bundled with the shell and ordered by publication, newest first.
export const WEB_VERSION = "0.2.22";
export const releaseNotes = [
  {
    version: "0.2.22", date: "2026-12-12",
    Fixed: [
      "Import from iCloud rechecks saved versions before reporting missing history. Superseded pieces and confirmed permanent deletions no longer block a verified copy.",
      "If a required version still can’t be verified, the check explains why and leaves your iCloud originals unchanged."
    ]
  },
  {
    version: "0.2.21", date: "2026-12-12",
    New: [
      "Arbor opens your Arbor account on the web and in the installed app. Sign in with your passkey and recovery key.",
      "Choose Import from iCloud to copy your private library. Your originals stay in iCloud."
    ],
  },
  {
    version: "0.2.20", date: "2026-12-12",
    New: [
      "Invited testers can open a separate Arbor Cloud library with a passkey and recovery key. Existing iCloud libraries stay in place.",
      "In Arbor Cloud, start a shared note or share a supported text copy. Invite someone to view or edit together in real time."
    ],
  },
  {
    version: "0.2.19", date: "2026-12-12",
    Improved: [
      "Auto-file compares new notes with the contents of your folders. Long dictations need agreement across multiple passages.",
      "If the device that created a note closes before filing finishes, another updated device can pick up the pending request."
    ],
  },
  {
    version: "0.2.18", date: "2026-12-12",
    New: [
      "Open a private note to play recordings and download files uploaded by the updated iPhone app. Large originals load on request."
    ],
  },
  {
    version: "0.2.17", date: "2026-12-12",
    Improved: [
      "New notes and recovered captures save as rich documents. Markdown is available for export only.",
      "Folder ZIP downloads now include rich notes in the selected folder and its subfolders."
    ],
  },
  {
    version: "0.2.16", date: "2026-12-12",
    Fixed: [
      "Dictated notes skip hesitation words when choosing a title. Arbor can replace a filler-only generated title while keeping your own headings.",
      "When an iPhone dictation synced in two formats, matching copies now appear once in the note list."
    ],
  },
  {
    version: "0.2.15", date: "2026-12-12",
    Improved: ["Your profile icon is slightly larger at the bottom of the desktop sidebar."],
  },
  {
    version: "0.2.14", date: "2026-12-12",
    Fixed: [
      "If Apple sign-in takes you back to setup, choose Open Apple in a new window. Arbor keeps your workspace open while it verifies your account."
    ],
  },
  {
    version: "0.2.13", date: "2026-12-12",
    Fixed: [
      "Reconnect to iCloud now restores your saved workspace when the browser omits the referring page on return from Apple. Arbor checks that the Apple Account matches your notes before reconnecting."
    ],
  },
  {
    version: "0.2.12", date: "2026-12-12",
    Improved: [
      "The Arbors icon now uses two round rings. Before your first discovery, you can start writing directly from Arbors."
    ],
  },
  {
    version: "0.2.11", date: "2026-12-12",
    Improved: [
      "Look for two overlapping circles in the sidebar to open Arbors. A dot marks new discoveries."
    ],
  },
  {
    version: "0.2.10", date: "2026-12-11",
    Improved: [
      "Arbors Beta syncs saved themes, hidden connections and reflection history with iPhone. Matching discoveries and readings can open without running the model again."
    ],
  },
  {
    version: "0.2.9", date: "2026-12-11",
    Improved: [
      "Stop dictation in Quick Capture to save the note immediately. In an open note, speech goes straight into the editor. Choose Higher accuracy while recording if you need it.",
      "Quick Capture suggests an existing folder as you type or after a dictated note saves. Choose a folder yourself to keep that location."
    ],
  },
  {
    version: "0.2.8", date: "2026-12-11",
    Improved: [
      "Arbors now highlights ideas you’ve reflected on across at least three notes. Each opens directly from a simpler list with no save step."
    ],
  },
  {
    version: "0.2.7", date: "2026-12-11",
    New: [
      "Choose Review first while dictating, then Try higher accuracy to compare two local transcripts. The larger model downloads only when you ask for it."
    ],
    Improved: [
      "Dictation handles more spoken corrections, steps, email sign-offs and repeated phrases. You can review several grammar fixes together."
    ],
  },
  {
    version: "0.2.6", date: "2026-12-11",
    Fixed: [
      "Generated titles stay visible when you open a note after moving or restoring it.",
      "Devices coordinate indexing in iCloud so one can reuse the other’s work on the same saved note."
    ],
  },
  {
    version: "0.2.5", date: "2026-12-11",
    Fixed: [
      "Dictation waits for microphone input before showing Listening. The meter responds to quieter voices, and Arbor checks the background level before deciding a recording is silent."
    ],
  },
  {
    version: "0.2.4", date: "2026-12-11",
    Improved: [
      "Move to the left edge of a note to select it, or press X when the row has keyboard focus. Right-click for note actions. Selected notes share a floating toolbar."
    ],
  },
  {
    version: "0.2.3", date: "2026-12-11",
    New: [
      "Dictate in Quick Capture or a note. Arbor recognizes speech locally, formats spoken lists and headings, and keeps your original transcript available for review and undo."
    ],
    Improved: [
      "Clear false starts and corrections as you speak. Apply personal dictionary spellings and choose individual local grammar suggestions."
    ],
  },
  {
    version: "0.2.2", date: "2026-12-11",
    Improved: [
      "Quick Capture now checks spelling, capitalization, grammar and punctuation as you type. Select an underlined word or the suggestion count to review a change. Undo reverses a correction separately."
    ],
    Fixed: [
      "Starting a new thought after clearing a failed capture gives it a new identity. A different archived note no longer blocks saving your new text."
    ],
  },
  {
    version: "0.2.1", date: "2026-12-11",
    New: [
      "Arbor can reuse search indexes, generated titles and folder learning from another compatible device through your private iCloud database."
    ],
    Improved: [
      "Start writing in the body of a new note. Arbor fills in a title automatically, and your own title always takes priority.",
      "Automatic filing can recognize a clear match even when an existing folder has few examples."
    ],
  },
  {
    version: "0.2.0", date: "2026-12-11",
    New: [
      "Explore connections in your own writing. Turn on Arbors Beta in Settings → General to see recurring topics, read the passages behind them and follow related ideas.",
      "When your notes support a question, Arbors can offer one privately on this device. Write a reflection in a regular note or leave the question unanswered."
    ],
    Improved: [
      "Open an original passage in All Notes and return to the topic you came from. Switching tabs clears the return link."
    ],
  },
  {
    version: "0.1.85", date: "2026-12-11",
    New: [
      "Use Command on Mac or Control on Windows and Linux with B, I or U to toggle bold, italic or underline. Find more formatting commands in Keyboard shortcuts and customize them in Settings."
    ],
  },
  {
    version: "0.1.84", date: "2026-12-11",
    Improved: [
      "Archive now sits below Recall. The bottom of the desktop sidebar shows only your profile, which opens Settings."
    ],
  },
  {
    version: "0.1.83", date: "2026-12-11",
    Fixed: [
      "In Quick Capture, choose All Notes at the top of the folder menu or type /all to clear a folder choice.",
      "Quick Capture recognizes the same words across formatting changes. If the note is already in another folder, you can keep it there. When the text differs, you can compare the saved text before creating a new note."
    ],
  },
  {
    version: "0.1.82", date: "2026-12-11",
    Fixed: [
      "The download bar in App Updates now fills as Arbor checks each file and shows the percentage complete. It could stay empty in Safari."
    ],
  },
  {
    version: "0.1.81", date: "2026-12-11",
    Improved: [
      "On desktop, Recall results update as you type. Use the arrow keys to choose a match or clear the search field to return to your notes."
    ],
  },
  {
    version: "0.1.80", date: "2026-12-11",
    Improved: [
      "In Quick Capture, type / and a folder name. Press Enter or Tab, or click a folder, to choose it without adding the command to your note. Press Escape or type a space right after / to keep it as text."
    ],
    Fixed: [
      "Quick Capture checks a conflicting save again before asking you to retry. If the saved note differs, you can keep both with Save as new note."
    ],
  },
  {
    version: "0.1.79", date: "2026-12-11",
    Improved: [
      "On desktop, Recall shows results in the note list so you can open matches without losing your search. Matching words use a subtle tint of your accent color."
    ],
  },
  {
    version: "0.1.78", date: "2026-12-11",
    Improved: [
      "Follow future downloads with a slim progress bar in Settings → General → App Updates.",
      "Quick Capture now grows with your draft and keeps the folder picker and save shortcut in reach."
    ],
  },
  {
    version: "0.1.77", date: "2026-12-11",
    Fixed: [
      "Opening About this Note now centers the title and body beside the panel without changing line breaks. When space is tight, the panel opens below the note."
    ],
  },
  {
    version: "0.1.76", date: "2026-12-11",
    Improved: [
      "Settings groups related controls together. Use quick links on desktop or search for a setting in your own words.",
      "Select the info icon beside a setting to see how it works. Enabled switches now use your accent color."
    ],
  },
  {
    version: "0.1.75", date: "2026-12-11",
    Improved: [
      "Find All Notes, Recall and Arbors by their new sidebar icons. Recall stays in the upper right while you work in your notes.",
      "Use Back and Forward beside your tabs, and open a new note with the plus button after the last tab.",
      "Attach files, move a note directly to a folder or open its details from a compact row of controls."
    ],
  },
  {
    version: "0.1.74", date: "2026-12-11",
    Improved: [
      "Try themes, text sizes and colors in a full-window workspace during setup. The sample notes stay out of your library.",
      "Sign in to iCloud in the same tab on supported browsers. When you reconnect, Arbor brings you back to your note and cursor, with pending edits preserved."
    ],
  },
  {
    version: "0.1.73", date: "2026-12-11",
    Fixed: [
      "When Web reconnects, it keeps a rename on one device and body edits on another if they started from the same saved private note.",
      "Renaming an iPhone-generated title from the note list now saves it as an editable heading."
    ],
    Improved: ["Typing in a note does less work to refresh the sidebar and note previews."],
  },
  {
    version: "0.1.72", date: "2026-12-11",
    Improved: ["Privacy settings explain what the upload relay sends to Apple and what it keeps temporarily."],
  },
  {
    version: "0.1.71", date: "2026-12-11",
    Fixed: ["CloudKit uploads use one-time authorization. Larger shared attachments download when you ask for them."],
  },
  {
    version: "0.1.70", date: "2026-12-11",
    Fixed: [
      "Click a title generated on iPhone to edit it on Web. The title opens without a spare blank line.",
      "About this Note has more room and uses smaller text. Information and Formatting stay on one line."
    ],
  },
  {
    version: "0.1.69", date: "2026-12-11",
    Fixed: ["The hover highlight stays inside the open branch as it glides between notes. Top-level folder rows stay steady."],
  },
  {
    version: "0.1.68", date: "2026-12-11",
    Fixed: ["The hover highlight glides within a folder branch and goes straight to the hovered row when you cross into another branch."],
  },
  {
    version: "0.1.67", date: "2026-12-11",
    Fixed: [
      "The folder highlight glides between folders and notes as you move the pointer.",
      "Note previews use slightly smaller text at the restored rail width.",
    ],
  },
  {
    version: "0.1.66", date: "2026-12-11",
    Fixed: [
      "Folder hover stays in place. The active folder fills its row, with More before the count.",
      "Desktop tabs have room at the top, the default note list is narrower, and the footer icons are smaller.",
      "iPhone generated titles stay visible when opening notes and reopening the cached library. Web uses the iPhone’s greeting rotation for time of day and recurring meetings.",
    ],
  },
  {
    version: "0.1.65", date: "2026-12-11",
    Fixed: [
      "Open and close folders smoothly while your notes load. The folder rail stays usable and highlights the note open in the editor.",
      "Long names fit within the folder rail, leaving room for the More menu. The active note’s list highlight has balanced padding.",
      "The Arbor logo stays visible when the rail is collapsed, and the Canopy mark uses the transparency from the design.",
    ],
  },
  {
    version: "0.1.64", date: "2026-12-11",
    Fixed: [
      "Arbor restores the compact scale on laptops and tightens spacing in the sidebar, note list, tabs, and editor.",
      "Quick Capture keeps its folder picker within view, including with a long draft or increased browser zoom.",
    ],
  },
  {
    version: "0.1.63", date: "2026-12-11",
    Improved: [
      "Quick Capture saves the note in your chosen folder and returns you to the same note and reading position. Escape closes the folder picker and puts the caret back at the end of your draft.",
      "Desktop tabs, folders, and Settings have smoother transitions. Reduce Motion keeps these interactions immediate.",
    ],
  },
  {
    version: "0.1.62", date: "2026-12-11",
    Improved: ["Compare legacy and Flagship conflicts side by side in Settings. Review changed lines and note details, then choose which copy to move to Archive."],
    action: "flagship-migration",
  },
  {
    version: "0.1.61", date: "2026-12-11",
    Fixed: ["The Flagship converter recognizes copies with the same text and note ID even when formatting differs. It flags differences in text, links, code, or checklists for review."],
    action: "flagship-migration",
  },
  {
    version: "0.1.60", date: "2026-12-11",
    Fixed: ["The Flagship conversion button archives active legacy originals when a verified Flagship copy already exists. The sidebar reflects the archive as soon as iCloud confirms it."],
    action: "flagship-migration",
  },
  {
    version: "0.1.59", date: "2026-12-11",
    Fixed: ["Legacy notes can convert to Flagship even if they have version history or use a different Markdown spelling. Conversion keeps supported formatting and carries unsupported markup over as editable text."],
    action: "flagship-migration",
  },
  {
    version: "0.1.58", date: "2026-12-11",
    Fixed: ["Legacy conversion skips notes already in Archive. Settings shows a reason and diagnostic code for each conversion conflict."],
    action: "flagship-migration",
  },
  {
    version: "0.1.57", date: "2026-12-10",
    Improved: ["Folder rows and the notes inside them use one even spacing. A closed folder no longer leaves a gap."],
    action: "flagship-migration",
  },
  {
    version: "0.1.56", date: "2026-12-10",
    Improved: ["Desktop folders start closed. Click a folder row to open it, with its notes spaced further apart. Sidebar notes replace the current tab, and folders can be sorted by name, created date, or modified date."],
    action: "flagship-migration",
  },
  {
    version: "0.1.55", date: "2026-12-10",
    Improved: ["Desktop folders use the supplied disclosure triangle and folder outline. The guide line stays beside an open folder’s contents."],
    action: "flagship-migration",
  },
  {
    version: "0.1.54", date: "2026-12-10",
    Improved: [
      "The desktop workspace keeps navigation on the page background, with the note list and editor together on one rounded surface.",
      "Quick capture opens as a writing panel. You can choose a folder before creating the note.",
      "Opening a note, menus, and buttons move briefly and stay still when Reduce Motion is on.",
    ],
    action: "flagship-migration",
  },
  {
    version: "0.1.53", date: "2026-12-10",
    Improved: ["Convert all legacy notes to Flagship with one button press. Arbor checks the private library and converts notes it can verify in the same run; conflicts, unsupported content, and unverified attachment bytes stay unchanged."],
    action: "flagship-migration",
  },
  {
    version: "0.1.52", date: "2026-12-10",
    Fixed: ["Legacy-note migration now stays visible in Settings. If the signed-in account or iCloud setup does not meet the conversion checks, Arbor explains what is blocking it and shows the account-ID copy control."],
    action: "flagship-migration",
  },
  {
    version: "0.1.51", date: "2026-12-10",
    Improved: ["Settings → Library now lets the verified owner convert all eligible private legacy notes to Flagship after a read-only scan. Confirmed conversions keep verified originals recoverable in Archive. Notes with conflicts, unsupported content, or unverified attachments stay untouched. iPhone compatibility has not been independently verified; check a converted note on iPhone before continuing with a batch."],
    action: "flagship-migration",
  },
  {
    version: "0.1.50", date: "2026-12-10",
    Improved: ["The verified owner can run a read-only legacy migration scan in Settings → Library. Conversion stays disabled until iPhone compatibility is verified."],
    action: "flagship-migration",
  },
  {
    version: "0.1.49", date: "2026-12-10",
    Improved: [
      "One open tab checks iCloud about every two minutes, and about every five minutes after nothing has changed. A hidden tab does not check.",
      "The storage total stays as last measured until a file changes or you open storage. A total that is not current says so.",
    ],
    Fixed: ["Saving a note no longer checks iCloud every few seconds."],
  },
  {
    version: "0.1.48", date: "2026-12-10",
    Improved: ["The current release note now has a visible migration setup action. It opens owner verification; it does not migrate notes. A read-only scan and conversion remain gated on owner authorization and iPhone compatibility."],
    action: "flagship-migration",
  },
  {
    version: "0.1.47", date: "2026-12-10",
    Improved: ["Prepared guarded legacy-note migration support. Production access remains disabled pending owner verification and iPhone compatibility checks."],
  },
  {
    version: "0.1.46", date: "2026-12-10",
    Fixed: ["Publishing a view-only snapshot again includes the change tag iCloud requires, so a note that was already published can be published again."],
  },
  {
    version: "0.1.45", date: "2026-12-10",
    Improved: ["Prepared guarded legacy-note migration support. Production access remains disabled pending owner verification and iPhone compatibility checks."],
  },
  {
    version: "0.1.44", date: "2026-12-10",
    Fixed: ["A view-only link can be copied from the share dialog, and iCloud sharing errors include the reason iCloud sent."],
  },
  {
    version: "0.1.43", date: "2026-12-10",
    Fixed: ["Large rich notes and published snapshots use the asset identifier iCloud accepts, and restoring a note clears its archive time."],
  },
  {
    version: "0.1.42", date: "2026-12-10",
    Fixed: ["Sharing a note sends iCloud the asset identifier for the shared copy, and an iCloud save error includes the reason iCloud sent."],
  },
  {
    version: "0.1.41", date: "2026-12-09",
    Fixed: ["Saving an attachment sends iCloud the asset identifier it expects, and keeps the file description in an encrypted field."],
  },
  {
    version: "0.1.40", date: "2026-12-09",
    Fixed: ["When iCloud rejects an attachment, the row shows iCloud’s error code and the reason iCloud sent."],
  },
  {
    version: "0.1.39", date: "2026-12-09",
    Fixed: ["Saving an attachment sends iCloud the file receipt it documents, and leaves out any other receipt fields."],
  },
  {
    version: "0.1.38", date: "2026-12-08",
    Fixed: ["Folders deleted on another device disappear from the Web sidebar, including folders left behind in a browser’s saved library."],
  },
  {
    version: "0.1.37", date: "2026-12-08",
    Fixed: [
      "When iCloud asks Arbor to wait, syncing notes resumes from the last page it received.",
      "Auto-filing works when archived notes still refer to removed folders and retries if the library changes before a move is saved.",
      "A clearly matching new note can file into a folder with one confirmed example.",
    ],
  },
  {
    version: "0.1.36", date: "2026-12-08",
    Fixed: ["Arbor checks iCloud less often while the Web app is idle and pauses background checks in hidden tabs. Checks pick up when you return or after your edits save."],
  },
  {
    version: "0.1.35", date: "2026-12-07",
    Fixed: ["Background iCloud retries stay quiet while you type."],
    Improved: ["Folder Suggestions fetches notes in batches to make fewer iCloud requests."],
  },
  {
    version: "0.1.34", date: "2026-12-07",
    Fixed: ["Rich note edits stay queued and retry automatically when iCloud limits requests during typing."],
  },
  {
    version: "0.1.33", date: "2026-12-07",
    Fixed: ["Synced note titles use the same full color as other note titles."],
  },
  {
    version: "0.1.32", date: "2026-12-07",
    Fixed: ["Folder Suggestions can check recent notes in larger libraries and skip unrelated notes it can’t verify."],
  },
  {
    version: "0.1.31", date: "2026-12-07",
    Fixed: ["An up-to-date title generated by iPhone can appear in Web without changing the note’s content."],
    Improved: ["Your automatic filing setting follows your Apple Account across updated Arbor clients."],
  },
  {
    version: "0.1.30", date: "2026-12-07",
    Fixed: ["Moving a note to a folder no longer depends on automatic filing evidence.",
      "Web sharing now sends CloudKit the documented parent reference for snapshots and shared files."],
  },
  {
    version: "0.1.29", date: "2026-12-06",
    Fixed: ["Loading a note preview no longer replaces its title and pin controls or breaks later list refreshes."],
  },
  {
    version: "0.1.28", date: "2026-12-04",
    Fixed: ["CloudKit attachment and sharing uploads now use bounded, fixed-length requests. Upload rejections report their HTTP status accurately."],
  },
  {
    version: "0.1.27", date: "2026-12-04",
    Fixed: ["Sharing notes with attachments now routes CloudKit uploads through an Arbor relay when Apple’s browser upload endpoint cannot return a response. The relay does not store upload copies."],
  },
  {
    version: "0.1.26", date: "2026-12-04",
    Improved: ["Share rich notes with their attachments; photos, PDFs, and other files keep their place in the shared note.",
      "The default workspace scale is now labeled 100% at the former 110% size, with saved scale choices adjusted to keep their physical sizes."]
  },
  {
    version: "0.1.25", date: "2026-12-04",
    Improved: ["Recall uses titles, headings and the words in your notes to find passages on your device. You can open separate matching passages in the same note. Exact note titles appear first, even when a newer note starts with the same words.",
      "You can search for an attached file by its name."],
    Fixed: ["Opening a rich-text search result highlights the matching words. Returning to it with the browser’s Forward button follows the original passage.",
      "Dated searches use the dates written in the note. Questions about invoice numbers, prices, and similar values only suggest passages with supporting details.",
      "Selections still open when the list refreshes during a click. Reloaded notes sort by their updated dates, and batch moves to a folder or Archive show confirmation."]
  },
  {
    version: "0.1.24", date: "2026-12-04",
    New: ["Hide note breadcrumbs from General settings when you want more room around the editor."],
    Improved: ["Sort notes from a consistently spaced menu that stays above the note list.",
      "The profile button opens General settings, and the note search feature is now called Recall.",
      "CloudKit snapshot uploads use a browser-safe content type to avoid unnecessary cross-origin preflight requests."]
  },
  {
    version: "0.1.23", date: "2026-12-04",
    Improved: ["All releases now appear together in newest-first order.",
      "Jump to any version from its date rail, with new, improved, and fixed changes grouped beneath it."]
  },
  {
    version: "0.1.22", date: "2026-12-04",
    New: ["A floating toolbar keeps bulk note actions close while you select notes. The ⋯ menu can act on the full selection.",
      "Get one of 50 capture-focused welcome prompts, with local topic and folder context when your recent notes reveal a trend."],
    Improved: ["Folder suggestions appear in All Notes; the separate Unfiled view has been removed.",
      "Sorting controls stay above the scrolling note list, and ordered-list structure and spacing persist when notes reopen or reload."]
  },
  {
    version: "0.1.21", date: "2026-12-04",
    Fixed: ["Sharing options work for rich notes. People you invite get the note’s underline, highlight, and fonts."]
  },
  {
    version: "0.1.20", date: "2026-12-04",
    New: ["Start with a time-of-day greeting and capture a thought with the New Note + button.",
      "Pinned notes show a pin in the list, and dragging a selected note moves the full selection to a folder."],
    Improved: ["Note selection actions now stay in the ⋯ menu and clear when the last note is deselected. Sorting, editor header alignment, and heading tooltips have been refined.",
      "The collapsed sidebar hides folder menus, and note titles keep their full preview width until hover reveals actions."]
  },
  {
    version: "0.1.19", date: "2026-12-04",
    New: ["Sort notes from the list header and select them with the row hover controls.",
      "Pin a note across All Notes, or within a folder and its subfolders. Pins sync between web Notes browsers.",
      "New notes begin with an H1. Choose H1 or H2 directly from the formatting toolbar."],
    Improved: ["Recall results dim the workspace behind them. Note menus, tab spacing, and the Archive rail have been refined."]
  },
  {
    version: "0.1.18", date: "2026-12-04",
    New: ["Recall and sort your notes, reorder notes and folders, and move a multi-selection with Undo.",
      "Use the formatting toolbar, quick insert, and Attach controls to work with notes. Open note and folder menus with visible buttons, keyboard shortcuts, or touch gestures.",
      "Use note breadcrumbs and Back/Forward navigation, and find the keyboard shortcut guide from the sidebar."],
    Improved: ["Manual note order syncs per folder to your iCloud devices. Shared rich notes can be filed in your own folders.",
      "Selection, reorder, and move actions have keyboard access, visible focus, and screen-reader status announcements."]
  },
  {
    version: "0.1.17", date: "2026-12-04",
    New: ["Unfiled suggests folders for notes that belong together. Review the notes, change the folder name or selection, and choose Create Folder or Ignore. You can undo a confirmed move.",
      "You can turn Suggest folders on or off independently of Auto-file in Settings or during setup."]
  },
  {
    version: "0.1.16", date: "2026-12-04",
    Improved: ["Auto-file learns from notes you deliberately move or choose to keep in a folder. Undoing a placement helps Arbor avoid repeating it. New notes stay in Unfiled when the evidence is unclear."]
  },
  {
    version: "0.1.15", date: "2026-12-03",
    Improved: ["Markdown imports that preserve their title and formatting exactly can now open as rich-text notes. If Arbor files a new import, its summary shows the destination and offers Undo."],
    Fixed: ["Retrying a rich-text import after a lost iCloud response can recover the saved note without creating or filing a second copy."]
  },
  {
    version: "0.1.14", date: "2026-12-03",
    Improved: ["The bottom-left sidebar now shows Archive above storage usage, with your profile at the bottom. All three icons share the same size."]
  },
  {
    version: "0.1.13", date: "2026-12-03",
    Improved: ["Photo and video cards fit their previews. Select a PDF’s filename to open it, with file type and size underneath.",
      "Archive and your profile sit closer together at the bottom left of the sidebar. The storage ring shows the percentage used in its center."]
  },
  {
    version: "0.1.12", date: "2026-12-03",
    Improved: ["Files appear in rounded cards at their place in the note. If iCloud can’t confirm an upload, the card keeps the browser copy available for retry.",
      "The bottom of the sidebar groups storage usage, Archive and your profile. The Free storage meter includes saved note contents and attachment originals."]
  },
  {
    version: "0.1.11", date: "2026-12-03",
    Fixed: ["The paperclip stays beside the About this Note button when the panel is open, including on narrow screens."]
  },
  {
    version: "0.1.10", date: "2026-12-03",
    New: ["Attach files to shared notes with the paperclip, paste, or drag and drop. Editors can add and remove files, and viewers can open and download them.",
      "Publishing a view-only snapshot includes copies of its files. Publish again to update what readers see."]
  },
  {
    version: "0.1.9", date: "2026-12-03",
    New: ["In a private rich-text note, use the paperclip, paste a file, or drag it into the editor. Photos and videos appear inline. Audio and other files appear below the title."]
  },
  {
    version: "0.1.8", date: "2026-12-03",
    Improved: ["Restoring a private note version now checks its Web attachments before changing the note. If an original can’t be recovered, you can retry with the current note intact."]
  },
  {
    version: "0.1.7", date: "2026-12-03",
    New: ["Open About this Note → Information → History to restore an earlier version of a private rich-text note. Versions preserve formatting, lists, and attachment references. You can undo a restore."]
  },
  {
    version: "0.1.6", date: "2026-12-03",
    Fixed: ["When two browsers insert different text at the same position in a private rich-text note, Arbor can keep both insertions and the text you continued typing while the note saved.",
      "When two browsers replace the same word, Arbor uses the later edit time. Edits to another paragraph and changes to a task’s text can sync alongside it."]
  },
  {
    version: "0.1.5", date: "2026-12-02",
    Improved: ["In General settings, App Updates now groups the version, update check, and release notes in the same layout as other settings."]
  },
  {
    version: "0.1.4", date: "2026-12-02",
    New: [
      "When you pause in a new, unfiled note, Arbor can move it into an existing folder if there’s a clear match. Choose Undo to put it back. You can turn automatic filing off in Settings.",
      "Newly imported notes can also be filed. The import summary shows where they went and lets you undo each move.",
      "Reorganize Library in Settings lets you preview folder suggestions for new unfiled notes and choose which ones to move.",
      "Read what changed in this release and earlier releases in Settings, even when you’re offline."
    ]
  },
  {
    version: "0.1.3", date: "2026-12-02",
    Fixed: ["Quick Capture starts outside folders, even when you open it from inside a folder."]
  },
  {
    version: "0.1.2", date: "2026-12-02",
    New: ["New private notes use rich text by default. You can format them as you write."]
  },
  {
    version: "0.1.1", date: "2026-12-02",
    Improved: ["Arbor finds private rich-text notes saved in iCloud and picks up edits made in another browser."]
  },
  {
    version: "0.1.0", date: "2026-12-02",
    Improved: ["The note list groups dates using your chosen start of the week. You can find the running web version in Settings."]
  }
];

export const releaseTitles = {
  "0.2.3": { title: "Local dictation in notes and Quick Capture", summary: "Format speech, correct clear restarts and keep the original for review." },
  "0.1.72": { title: "Upload privacy details" },
  "0.1.71": { title: "Safer attachments" },
  "0.1.70": { title: "Edit synced titles and read note details" },
  "0.1.69": { title: "Keep folder rows steady during hover" },
  "0.1.68": { title: "Steady folder hover" },
  "0.1.67": { title: "Folder hover and note preview text" },
  "0.1.66": { title: "Desktop rail and iPhone title fixes" },
  "0.1.65": { title: "Responsive folder navigation" },
  "0.1.64": { title: "Tighter desktop spacing" },
  "0.1.63": { title: "Quick Capture stays in place" },
  "0.1.62": { title: "Review legacy note conflicts side by side" },
  "0.1.61": { title: "Compare the content of legacy duplicates" },
  "0.1.60": { title: "Archive legacy duplicates after conversion" },
  "0.1.59": { title: "Convert the current version of legacy notes" },
  "0.1.58": { title: "Legacy conversion conflict details" },
  "0.1.57": { title: "Even folder spacing" },
  "0.1.56": { title: "Desktop folder spacing" },
  "0.1.55": { title: "Desktop folder icons" },
  "0.1.54": { title: "Desktop workspace" },
  "0.1.53": { title: "Convert legacy notes in one step" },
  "0.1.52": { title: "Show legacy migration setup" },
  "0.1.51": { title: "Convert eligible legacy notes" },
  "0.1.50": { title: "Read-only legacy migration scan" },
  "0.1.49": { title: "Quieter iCloud checks" },
  "0.1.48": { title: "Find the legacy note migration setup" },
  "0.1.47": { title: "Guarded legacy note migration" },
  "0.1.45": { title: "Guarded legacy note migration" },
  "0.1.46": { title: "Publish an existing snapshot" },
  "0.1.44": { title: "View-only share link" },
  "0.1.43": { title: "Rich note and published assets" },
  "0.1.42": { title: "Sharing record fields" },
  "0.1.41": { title: "Attachment record fields" },
  "0.1.40": { title: "iCloud’s attachment error" },
  "0.1.39": { title: "Documented attachment receipts" },
  "0.1.38": { title: "Synced folder removals" },
  "0.1.37": { title: "Resume iCloud note sync" },
  "0.1.36": { title: "Fewer background iCloud checks" },
  "0.1.35": { title: "Quieter iCloud retries" },
  "0.1.34": { title: "Steadier iCloud saves while typing" },
  "0.1.33": { title: "Full color for synced titles" },
  "0.1.32": { title: "More reliable folder suggestions" },
  "0.1.31": { title: "Shared titles and filing preferences" },
  "0.1.30": { title: "Folder moves and sharing" },
  "0.1.29": { title: "Steadier note lists", summary: "Note titles and controls stay intact while previews load." },
  "0.1.26": { title: "Share notes with their files", summary: "Invite people to rich notes with attachments and use the new 100% workspace baseline." },
  "0.1.25": { title: "Find the passage you remember", summary: "Recall uses the words, headings, and dates in your notes to find and open original passages." },
  "0.1.24": { title: "Recall and note controls", summary: "Open General settings from your profile and choose whether to show note breadcrumbs." },
  "0.1.23": { title: "A clearer history of Arbor", summary: "A spacious release timeline makes changes easier to scan by version and date." },
  "0.1.22": { title: "Thoughts move with you", summary: "Capture, sort, pin, and organize notes with a smoother set of everyday controls." },
  "0.1.21": { title: "Sharing rich notes", summary: "Share formatted notes while keeping ownership and file limits clear." },
  "0.1.20": { title: "Capture and organize faster", summary: "Start writing from a more useful welcome screen and move groups of notes with less friction." },
  "0.1.19": { title: "Sort, pin, and format", summary: "Get direct access to the controls that help you shape a note and find it again." },
  "0.1.18": { title: "Everyday note workflows", summary: "Work with richer notes, attachments, folders, and selection actions." },
  "0.1.17": { title: "A clearer way to file related notes", summary: "Review suggested groups and choose what belongs in a folder." },
  "0.1.16": { title: "Filing learns from your choices", summary: "Automatic filing improves as you move notes or choose to keep them in place." },
  "0.1.15": { title: "Bring Markdown notes into Arbor", summary: "Import rich notes while preserving their title and formatting when possible." },
  "0.1.14": { title: "Archive is easier to find", summary: "A more consistent sidebar puts archived notes where you expect them." },
  "0.1.13": { title: "File previews and sidebar refinements", summary: "Open common attachments more easily and find sidebar tools at a glance." },
  "0.1.12": { title: "Attachment cards and storage details", summary: "See files in context and understand how much storage the library uses." },
  "0.1.11": { title: "More room for note controls", summary: "Keep attachment and note information controls together on narrow screens." },
  "0.1.10": { title: "Attach and share files", summary: "Add files to private or shared notes and include them in published snapshots." },
  "0.1.9": { title: "Files belong in your note", summary: "Add photos, videos, audio, and other files while you write." },
  "0.1.8": { title: "Safer version restores", summary: "Check that attachments are available before restoring an earlier note." },
  "0.1.7": { title: "Restore a note’s history", summary: "Review and restore earlier versions of private rich-text notes." },
  "0.1.6": { title: "Keep concurrent edits", summary: "When the same note changes in two browsers, Arbor preserves compatible edits." },
  "0.1.5": { title: "App updates in one place", summary: "Find the version, update check, and release notes together in General settings." },
  "0.1.4": { title: "Filing that follows your lead", summary: "Review automatic filing and folder suggestions before Arbor moves a note." },
  "0.1.3": { title: "Quick Capture starts where expected", summary: "Start a quick note without accidentally placing it in the open folder." },
  "0.1.2": { title: "Write in rich text", summary: "Format private notes as you write, without switching to a separate editing mode." },
  "0.1.1": { title: "Private notes sync across browsers", summary: "Arbor finds private rich-text notes saved in iCloud and picks up browser edits." },
  "0.1.0": { title: "A focused note list", summary: "The first web release groups notes by date and shows the running version in Settings." }
};

export const sectionNames = ["New", "Improved", "Fixed"];
export const isVersion = value => typeof value === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value);
export function validRelease(entry) {
  if (!entry || !isVersion(entry.version) || typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return false;
  const date = new Date(entry.date + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === entry.date &&
    Object.keys(entry).every(key => ["version", "date", "action", ...sectionNames].includes(key)) &&
    (entry.action === undefined || entry.action === "flagship-migration") &&
    sectionNames.every(key => entry[key] === undefined || (Array.isArray(entry[key]) &&
      entry[key].every(line => typeof line === "string" && line.trim().length > 0)));
}

export function validateReleaseNotes(entries, version) {
  if (!Array.isArray(entries) || !entries.length || entries[0]?.version !== version ||
      !entries.every(validRelease) || new Set(entries.map(row => row.version)).size !== entries.length ||
      entries.some((row, i) => i && (row.date > entries[i-1].date ||
        row.version.localeCompare(entries[i-1].version, "en", { numeric: true }) >= 0))) {
    throw new Error("Release notes must include the running Web version and valid, unique entries in newest-first order.");
  }
}
