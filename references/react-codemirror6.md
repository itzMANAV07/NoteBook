Source URL(s): https://codemirror.net/docs/ref/ , https://codemirror.net/examples/config/
Retrieval date: 2026-12-15
Library / Spec version: CodeMirror 6 (`@codemirror/state`, `@codemirror/view`)
Verified: yes

# CodeMirror 6 in React & Accessibility Notes

## 1. Bundle Budget & M1 vs CodeMirror 6

- NoteBook's Gate G5 sets an initial JS budget of `<= 120 KB` gzipped for MVP.
- Plain `<textarea>` works cleanly in M1 if keeping initial shell tiny; when integrating CodeMirror 6, mount `EditorView` inside a React `useRef` + `useEffect` cleanup lifecycle (and code-split heavy language modes if any).

## 2. React Lifecycle Pattern

- Create `EditorState` with extensions and mount `new EditorView({ state, parent: containerRef.current })`.
- Destroy the `EditorView` instance (`view.destroy()`) in the `useEffect` cleanup function.
- Dispatch programmatic updates carefully via `view.dispatch({ changes: ... })` without resetting cursor/selection when external poll updates are merged or reconciled.

## 3. Accessibility (`aria-label`, Screen Readers, Focus)

- CodeMirror dynamically builds `.cm-content` (`contenteditable` / `role="textbox"`). Putting `aria-label` on the outer wrapper `<div>` does **not** label the textbox for assistive tech.
- Use `EditorView.contentAttributes.of(...)` to attach `aria-label` (or `aria-labelledby`) and `aria-describedby` directly onto `.cm-content`:
  ```ts
  EditorView.contentAttributes.of({
    'aria-label': 'Pad editor',
    'aria-describedby': 'pad-status-hint',
  });
  ```
- Ensure `:focus-visible` styling and Tab behavior do not create an inadvertent keyboard trap without documenting/supporting `Escape` or accessible focus exit (WCAG 2.1.2 No Keyboard Trap).
