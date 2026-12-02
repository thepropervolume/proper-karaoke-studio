# KaraStudio workspace

The startup screen matches KaraStudio’s saved Day or Night appearance. Hover or focus the question mark for licensing information. Select **thepropervolume.com** to open the website in your browser. Press **Esc** to dismiss the screen while the editor opens.

KaraStudio uses Booth’s navigation rail, application mark, appearance colors, and playback controls. The singer preview stays in the center while the right panel changes between **Audio Stems**, **Lyrics**, and **Export**. The bottom transport keeps playback position, volume, and the waveform in the same place.

- Import or record audio in **Audio Stems**. Change a stem’s role, voice label, and volume in its card.
- In **Lyrics**, enter the artist and song title and choose **Fetch & Format Lyrics**. KaraStudio looks up lyrics through ktools and formats the draft with your current line lengths. Review the recording and choose **Use This Draft**. **Build Cues** is the separate step that applies the draft to the cue sheet. If the formatter cannot finish, you can use the fetched text. See [ktools setup](cli.md#download-lyrics-with-ktools) for the folder and Python settings.
- Use **Lyrics** to import a file or paste text into **Lyrics Text**. When a JSON search result has several lyric versions, pick the recording that matches your audio. Set the minimum, target, and maximum characters per line, then use **Format Lyrics** to reflow the draft. The defaults are 10, 19, and 26 characters. **Build Cues** asks before replacing existing timings. Choose the audio for **AI Sync**, or time lines and words manually. Each row contains the lyric and its start/end values. Expand **Word timings** to edit individual words.
- Type `per/fect` in a lyric row or draft to time `per` and `fect` separately. Singers see `perfect`. Type `\/` for a slash that singers should see. When a word already has timing, adding a split estimates the new boundary inside that word and keeps its neighbors in place. For a line with no word timings, use **Split Line into Word Timings**, **Time Words**, or **AI Sync**.
- Click a lyric block below the waveform to seek there and open that row in the cue sheet with its word timings expanded. You can also use the waveform’s **Lyric cue** picker with the keyboard.
- Select a cue on the waveform or from the waveform selector. Seek to the new position and select **Move to playhead** to shift that cue with its existing word offsets. Drag the waveform’s top edge to adjust its height. Ctrl+click or Ctrl+scroll zooms at the pointer, Ctrl+Shift+click zooms out, and the scroll wheel pans once zoomed in. The transport buttons skip back 5 seconds and forward 10 seconds.
- **Time Lines** and **Time Words** start at the current playhead. Use **Undo** and **Redo** to step through taps. **Cancel Timing** restores all prior timings, and **Finish Timing** keeps the captures. Right-click a timing input to use **Set to Current Position** or the standard editing commands. Select a line without timed words and choose **Split Line into Word Timings** to divide its duration equally. If KaraStudio cannot infer the duration, its word timing fields stay blank until you supply them.
- Use [**Sync Section**](lyric-synchronization.md#repair-one-section) to repair a cue range against a chosen portion of the audio while keeping other cues intact.
- Open **Lyric Appearance** beside the singer preview or in **View**. Use **Lines on Screen** to set two to six rows. KaraStudio starts with four unless you save a different default. Projects saved with one row open with two. You can choose a bundled font or import a TrueType or OpenType file with **Add Font**, then set its size, line height, casing, and colors. A finished lyric normally starts fading halfway through the next sung line in the preview and MP4, and the next lyric for its row then fades in. Rows clear for instrumental breaks and make space for their next sung cue. [Authored CD+G](cdg.md) uses the same lyric timing with crisp row changes.
- Choose **Shift Timings** in Lyrics to move the current line, selected cues, or every cue. Enter the number of seconds and choose **Earlier** or **Later**. Word timings move with their cue. In **Selected cues**, use the checkboxes or Shift-click to select a range. **Undo Shift** reverses the most recent move.
- Enable the **Song Progress Bar** or **Countdown Bar** in Lyric Appearance to set its size, position, and colors. The song bar fills throughout playback. The countdown fills during the intro or a break that meets the minimum duration, then clears ahead of the next lyrics.
- **Lead-In Cue** glides toward the upcoming lyric and reaches the first letter when it’s time to sing. The first lyric always gets a 1.5-second count-in. Playback from the start and MP4 export add a brief silent lead-in if the recording starts singing sooner. In **Lyric Appearance**, adjust **Minimum Lyric Gap** (four seconds by default) or turn off **Repeat After Lyric Gaps**.
- Use **Choose Backdrop** in Lyric Appearance or the image button beside the preview to pick a PNG, JPEG, GIF, or MP4. GIFs and MP4s follow playback and seeking, with **Loop** enabled by default. When a backdrop finishes with looping off, the selected background color fills the remaining time. KaraStudio mutes the backdrop in the preview and MP4 export. Projects and TPV kits retain visual settings and selected assets. LRC, SRT, and lyric JSON keep the original text.
- Open **View → Video Presentation** or choose the film icon beside the singer preview. Place a logo in any corner with its own size, padding, and opacity. Enable **Title Screens** for opening, closing, or both. Cards can follow the song title and artist or use your own text. **Animations** supports a video before the opening title and another after the closing title, each with its own speed, transitions, and audio control. **Preview Video** plays the MP4 timeline while the lyric editor keeps its place.
- Title screens can inherit the song backdrop, use a separate image or muted video, or use a solid color. Adjust the color opacity to tint a backdrop. Add optional footer text with its own font, size, and color. **Cross Dissolve** blends adjacent scenes. After the last scene, the picture goes to black while any remaining song audio finishes.
- Use **Export** to choose 720p, 1080p, or 4K UHD and control MP4 compression. A 4K source backdrop retains its detail at 4K export. Set **Lyric Offset (ms)** to delay cues with a positive value or bring them forward with a negative value. This applies to newly rendered lyrics and lyric files as a separate export setting.
- KaraStudio starts the song immediately when the opening and countdown fit before the first lyrics. A longer opening adds only the extra time it needs. The closing starts after the final lyric fades. The full song audio continues underneath the closing when needed.
- Use **File** to open, save, or export a project. **File → Export As** offers MP4, TPV kit, lyric files, authored CD+G, and the original CD+G when it is attached. Open **Edit → Preferences** for workflows and integrations. **Window → Toggle Full Screen** fills the display.
- Use **File → Open Recent** to reopen any of the last 10 projects you opened or saved on this computer. **Clear Recent Projects** removes the list and keeps the project files.

In **Preferences**, **Save Session Settings** applies changes until KaraStudio closes. Open its caret menu and choose **Save as Default Settings** to reuse them at the next launch. Individual Reset buttons restore saved defaults. Use **Restore Factory Settings** to bring back the shipped values, then choose a save scope.

Use **Help → Documentation** to open the bundled guides. **Help → Keyboard Shortcuts** opens the preferences for assigning shortcuts and opening the JSON files. [Keyboard shortcut guide](keyboard-shortcuts.md)

Use **Help → Check for Updates** to check immediately. Choose and save the startup behavior in **Preferences → Updates**. A verified installer can wait until you quit. [KaraStudio updates](releases.md#update-karastudio)

**Help → About** shows your installed version. **Help → What’s New** opens the bundled release notes. [What’s New](whats-new.md)

In **Lyric Appearance → Presets**, use **Save as Default** to start new projects with the current style. Existing projects retain their saved style. Name a look with **Save New**, then choose it from the list to **Apply**, **Update Selected**, or **Export** it. Move the resulting JSON to another computer and use **Import**. Custom lyric fonts travel with presets by default. If you clear **Include Font**, KaraStudio uses a matching font already in its library or falls back to Sans Serif. Title screens have a separate preset list. A title preset set to use the lyric font inherits the project's selected lyric font.

Drag the divider beside the inspector to resize it. When focused, the divider also accepts the Left and Right arrows. Double-click to restore the default width. Set the app's Day or Night theme and blue, pink, or purple accent from **View** or the toolbar palette. KaraStudio remembers the selected app appearance and inspector width on this computer.

KaraStudio ships the same bold Liberation fonts for preview and export. Backdrop media fills and crops to 16:9 in both. GIF preview uses the FFmpeg path in Preferences. CD+G keeps its standard resolution and limited color palette. [Liberation Fonts license](../public/lyric-fonts/LICENSE)

| Action | Shortcut |
| --- | --- |
| Open project | Ctrl+O / Cmd+O |
| Save project | Ctrl+S / Cmd+S |
| Save as a new project | Ctrl+Shift+S / Cmd+Shift+S |
| Preferences | Ctrl+, / Cmd+, / Alt+, |
| Play or pause | Space |
| Capture the next line or word during manual timing | Space |

Space keeps its usual behavior in text fields, and manual timing also has dedicated buttons in the playback bar.
