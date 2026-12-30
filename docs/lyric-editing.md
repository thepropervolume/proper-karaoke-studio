# Editing timed lyrics

## Find a lyric and jump to the recording

Press **Ctrl+F** (**Cmd+F** on macOS) and type a phrase. The first result moves the playhead to the matching timed word or syllable. If word timings are missing, the playhead goes to the line start. Press **Enter** for the next match, **Shift+Enter** for the previous match or **Escape** to close search.

Use **Aa** for case-sensitive matches. Turn on `.*` for a regular expression. Search runs on the displayed lyrics within each line, so you can match across syllables without typing separators. Choose **Replace…** to edit one occurrence or **Replace All** to change every match. In regex mode, `$1` inserts the first captured group. For example, find `(night)time` and replace it with `$1 time` to make two words.

KaraStudio keeps the cue’s timing and singer, preserves matching words’ timestamps, and fits new words into the edited interval when possible. Listen back after changes to spacing or syllable count. **Undo** reverses a bulk replacement in one step.

## Move or duplicate a passage

In **Lyrics**, drag from empty space in the waveform across the line or word blocks you want. Hold **Shift** to extend the selection. Selecting a line includes its words once. Drag a selected block left or right to move the group by the same interval, stopping at the song boundaries.

Use **Ctrl+C** to copy, **Ctrl+X** to cut or **Delete** to remove the selection. On macOS use **Cmd** for clipboard shortcuts. Click the waveform at the desired start time, then press **Ctrl+V**. A pasted group creates new cues with the original singers and relative spacing. If the full selection would run beyond the track, choose an earlier start.

To move all lyrics relative to the audio, choose **Shift Timings → Entire song** and enter a signed millisecond offset. For example, `-125` advances the lyrics by one eighth of a second. Choose **Apply Shift**. The audio stays in place.

## CLI

Use one-based cue and timed word numbers. `3` selects all of line three and `4:2` selects the second timed word or syllable of line four. Find returns positions in seconds. Replace, shift, move and copy save changes to the specified project.

```sh
karastudio-cli lyrics find "nighttime" --project "Song.json.psj"
karastudio-cli lyrics replace '(night)time' '$1 time' --regex --first --project "Song.json.psj"
karastudio-cli lyrics shift --offset-ms=-125 --project "Song.json.psj"
karastudio-cli lyrics move 3 4:2 4:3 --offset-ms=250 --project "Song.json.psj"
karastudio-cli lyrics copy 3 4:2 4:3 --at 47.250 --project "Song.json.psj"
```

The quoting above works in Bash and PowerShell. For case-sensitive matching pass `--case-sensitive`. Omit `--first` to replace all matches. `lyrics copy` duplicates the selection directly at the requested time in seconds.
