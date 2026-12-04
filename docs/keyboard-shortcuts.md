# Keyboard shortcuts

Open **Preferences → Keyboard Shortcuts** or press **Ctrl+/**, **Cmd+/**, or **F1**. Click an assigned key to replace it, choose **+ Add** to assign an alternate, or use **×** to remove an assignment. Press **Save Shortcuts** to use your changes right away. Shortcut changes save separately from the Preferences split button. **Reset to Defaults** restores and saves the original bindings.

| Action | Defaults |
|---|---|
| Open / Save Project | Ctrl+O / Ctrl+S or Cmd+O / Cmd+S |
| Save Project As | Ctrl+Shift+S or Cmd+Shift+S |
| Open Preferences | Ctrl+, or Cmd+, or Alt+, |
| Show Keyboard Shortcuts | Ctrl+/ or Cmd+/ or F1 |
| Import Audio | Ctrl+I or Cmd+I |
| Import Lyrics | Ctrl+Shift+I or Cmd+Shift+I |
| Play / Pause | Space |
| Jump to Start | Home |
| Skip Back 5 Seconds / Forward 10 Seconds | Left / Right |
| Format Lyrics | Ctrl+Shift+L or Cmd+Shift+L |
| Time Lines / Time Words | Alt+L / Alt+W |
| Toggle Full Screen | F11 or Ctrl+Cmd+F |
| Export MP4 | Ctrl+Shift+E or Cmd+Shift+E |
| Mark Line or Word during timing | Shift+Space |
| Split Line at Playhead | Ctrl+Enter |
| Undo / Redo Timing Mark | Ctrl+Z or Cmd+Z / Ctrl+Y or Ctrl+Shift+Z or Cmd+Shift+Z |
| Cancel / Finish Timing | Escape / Enter |

During **Time Lines** or **Time Words**, press **Shift+Space** to mark the next lyric and **Space** to play or pause. Typing and editing keys still work in text fields. Focused controls keep their normal navigation and activation keys, and the timing mark works from a focused button. If you assign the same chord to playback and a timing action, the timing action takes priority during capture. Escape cancels shortcut recording and Tab moves the focus to the Cancel Recording button.

## JSON configuration

The file buttons in **Keyboard Shortcuts** show the app's `settings.json` and `keybindings.json` in the file manager. **Edit Custom Shortcuts** opens the keybindings file in the default editor. Choose **Reload Shortcuts** after editing it, or restart KaraStudio. Close KaraStudio before editing `settings.json`.

Use physical key codes with `Control`, `Alt`, `Shift`, or `Meta`. For example, `{"open":["Control+KeyO","Meta+KeyO"],"export-mp4":[]}`. An empty array disables that action's shortcut. Saved overrides appear in the file, and omitted actions use their defaults where those bindings are free. KaraStudio updates untouched factory shortcut files that used Space for timing. Any custom assignments stay in effect. KaraStudio keeps the last working bindings if the file is malformed and leaves the file available for repair.
