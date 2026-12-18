# jq Lines

**Requires the [jq command-line tool](https://jqlang.org/download/) installed separately.**

Find the records you need in a JSON Lines log without leaving VS Code. Type a jq filter in the sidebar, run it, then click anywhere on a row in **jq Results** to highlight the original line in the editor above. Click the line number to move focus to the source and select the record.

- Check jq syntax while you type, with line and column diagnostics.
- Search 30 editable examples by task, field name or jq expression.
- Stream saved files from disk or query unsaved editor changes.
- See which records failed to parse while keeping results from valid lines.
- Copy results as JSONL or open them in a new editor.

## Requirements

Use VS Code 1.96 or newer on desktop. Install jq on the machine running the extension. For WSL, SSH or a dev container, install it in that environment.

| Platform | Terminal command |
| --- | --- |
| macOS with Homebrew | `brew install jq` |
| Windows with WinGet | `winget install jqlang.jq` |
| Debian or Ubuntu | `sudo apt-get install jq` |

Run `jq --version` to verify the installation. Open **jq Lines** and click **Check again** if prompted. The sidebar shows the detected version under the filter. If jq remains unavailable, click **Set jq path** and enter the absolute path in `jqLines.executable` in User Settings.

## Try it

1. Open a `.jsonl` or `.ndjson` file, or download the [sample event log](https://raw.githubusercontent.com/ben956/jq-lines/main/examples/events.jsonl).
2. Click the filter icon in the editor title bar or run **jq Lines: Open Filter** from the Command Palette.
3. Choose **HTTP events** from the **jq cheat sheet** or enter the filter below.
4. Click **Run Filter** or press **Cmd+Enter** on macOS or **Ctrl+Enter** on Windows and Linux.

```jq
select(.event_type == "http")
```

The sample returns **3 matches** on lines **2, 4 and 7**. To find the failed request on line 7, try `select(.http.status >= 400)`.

## Filter history

Click **History** or press **Alt+Down** (Option+Down on macOS) in the filter editor to browse recent filters. Type to see suggestions, with prefix matches first. Use the arrow keys and Enter to load a suggestion, or Escape to dismiss the list. Run the filter separately with **Cmd+Enter** or **Ctrl+Enter**.

jq Lines saves the last 20 distinct filters that compiled when you ran them in this workspace. **Clear history** removes saved filters and leaves the current editor text in place.

## Filters

Search the **jq cheat sheet** below the Run button by task, field name or jq syntax. Try **regex**, **src_ip** or **sort_by**. Click an example or press **Enter** in the search box to load the first visible match. Edit the field names for your data and run when ready. **Escape** clears the search.

| Goal | jq filter |
| --- | --- |
| Show all records | `.` |
| Match a source IP | `select(.src_ip == "192.0.2.10")` |
| Find HTTP failures | `select(.event_type == "http" and .http.status >= 400)` |
| Show only the source IP value | `.src_ip` |
| Keep the field name | `{src_ip}` |
| Show only HTTP status values | `select(.event_type == "http") \| .http.status` |
| Show selected fields | `{timestamp, event_type, src_ip}` |
| Show HTTP request paths | `select(.event_type == "http") \| .http.path` |

Use `select(condition)` to keep the matching records. A bare comparison like `.event_type == "http"` produces a Boolean for each input line. jq expressions may produce zero, one or many output values per record. The panel shows compact JSON and keeps repeated source line numbers when needed.

## Working with files

- The sidebar follows active `.jsonl`, `.ndjson` and `.jsonlines` editors. **Pick File** also accepts logs and other files with one JSON value per line. Files of 32 MiB or more selected through the picker are read directly without opening a text editor.
- Switching tabs keeps **jq Results** linked to the file you filtered. Click the filename in the results header to reopen the original file, or click a result to highlight its line. The sidebar shows which file the next run will use.
- Saved files stream from disk. Unsaved editor content takes precedence. Run again after editing the source or filter. **Stop** cancels a running query.
- Blank lines are ignored. The sidebar counts invalid JSON and per-record filter errors separately and links to the first five issues. Click a filter syntax diagnostic to move to the error.
- Toggle wrapping, copy the displayed results as JSONL, or use **Open in Editor** to create an unsaved document. The source stays unchanged.
- jq runs locally and receives the filter as a process argument.

## Settings and limits

| Setting | Default | Purpose |
| --- | --- | --- |
| `jqLines.executable` | Auto | Absolute path to jq. The extension checks PATH and common locations including `/opt/homebrew/bin/jq`. |
| `jqLines.maxResults` | 10,000 | Maximum number of displayed values, adjustable up to 100,000. |
| `jqLines.timeoutSeconds` | 60 | Time limit per run, adjustable up to 600 seconds. |

The extension also caps displayed output at 16 MiB. If a limit is exceeded, execution stops and the panel labels the preview as partial. Counts and copy/export apply to displayed values. Use a narrower filter to inspect more specific matches.

In Restricted Mode, workspace settings are ignored. The extension uses jq from standard installation directories or the absolute path set in User Settings. It only takes filters from the sidebar.

Use UTF-8 JSON Lines and per-record jq expressions. Each nonblank line is decoded with jq's `fromjson`. Pretty-printed multiline JSON, command-line flags, module imports and whole-file processing with `input`, `inputs` or slurp mode are outside this workflow. Numeric precision follows the installed jq build.

## Development

The source folder includes compiled webviews. Open it in VS Code and press **F5** to try the development extension with the sample. To rebuild, use Node.js 22 or newer, npm and jq.

```sh
npm ci
npm test
npm run package
```

The tests exercise file and in-memory input, syntax checks, output limits, cancellation and source line mapping. The packaged extension uses VS Code's extension API and bundled CodeMirror components. Third-party license notices are in `ThirdPartyNotices.txt`.

## Feedback

[Report a bug or request a feature](https://github.com/ben956/jq-lines/issues). Include the jq filter and a small example with any sensitive data removed.
