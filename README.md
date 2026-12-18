# jq Lines

Filter JSON Lines (JSONL) and NDJSON files with jq in VS Code. The sidebar checks syntax as you type. Run the filter to see the match count and inspect records in the **jq Results** panel at the bottom. Click any result's line number to jump to the original record.

## Try it

1. In VS Code, run **Extensions: Install from VSIX...** from the Command Palette and choose the supplied `.vsix` file. The extension needs a local installation of jq.
2. Open `examples/events.jsonl` from the source folder. Click the filter icon in the editor title bar or run **jq Lines: Open Filter**.
3. Choose **HTTP events** in the sidebar or type `select(.event_type == "http")`. The syntax check runs as you type. Click **Run Filter** or press **Cmd+Enter** on macOS or **Ctrl+Enter** on Windows or Linux.
4. The sample returns **3 matches** on lines **2, 4 and 7**. Click a result line number to jump to that source record. Try `select(.event_type == "ftp")` to see **No matches**.

## Filters

| Goal | jq filter |
| --- | --- |
| Show all records | `.` |
| Match a source IP | `select(.src_ip == "192.0.2.10")` |
| Find HTTP failures | `select(.event_type == "http" and .http.status >= 400)` |
| Show selected fields | `{timestamp, event_type, src_ip}` |
| Show HTTP request paths | `select(.event_type == "http") \| .http.path` |

Use `select(condition)` to keep the matching records. A bare comparison like `.event_type == "http"` produces a Boolean for each input line. jq expressions may produce zero, one or many output values per record. The panel shows compact JSON and keeps repeated source line numbers when needed.

## Working with files

- The sidebar follows active `.jsonl`, `.ndjson` and `.jsonlines` editors. **Pick File** also accepts logs and other files with one JSON value per line. Files of 32 MiB or more selected through the picker are read directly without opening a text editor.
- Saved files stream from disk. Unsaved editor content takes precedence. Run again after editing the source or filter. **Stop** cancels a running query.
- Blank lines are ignored. The sidebar counts invalid JSON and per-record filter errors separately and links to the first five issues. Click a filter syntax diagnostic to move to the error.
- Toggle wrapping, copy the displayed results as JSONL, or use **Open in Editor** to create an unsaved document. The source stays unchanged.
- The last successfully compiled filter you run is stored in VS Code workspace state. **Recent** keeps up to eight filters for the current session. jq runs locally and receives the filter as a process argument.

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
