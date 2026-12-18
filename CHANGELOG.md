# Changelog

## 0.3.4

- Show recent filters below the Run Filter button and status messages so suggestions never cover them.

## 0.3.3

- Keep results linked to their original source when switching tabs. Click the filename in the results header to reopen it, even after closing its tab.

## 0.3.2

- Click a result to highlight its source line while keeping focus in the results panel. Drag to select text or click the line number to jump to the source.

## 0.3.1

- Use the VS Code theme’s cursor color in the filter editor and show a text pointer when hovering over it.

## 0.3.0

- Search up to 20 recent filters as you type and recall them across workspace sessions.
- Navigate suggestions with the keyboard or clear saved filters from the History menu.

## 0.2.1

- Show the installed jq version and path in the sidebar.
- Provide setup instructions and a retry button when jq is unavailable. Keep Run Filter disabled until jq is detected.

## 0.2.0

- Search 30 jq examples in six collapsible groups below the filter editor.
- Load an example with a click or press Enter on a search result. Press Escape to clear the search.
- Browse examples while keeping the filter and Run button in view.

## 0.1.0

- Filter JSONL and NDJSON records with local jq and live syntax checks.
- Inspect matches, navigate to source lines, and copy or open results.
- Report malformed records and per-record errors separately.
