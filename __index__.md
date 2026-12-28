---
type: meta
---

## 규칙

- 고친 뒤 Obsidian 안에서도 확인 (`e2e/terminal.mjs`), 바꾼 동작의 확인을 더함. 셸이나 키를 바꾸면 Windows에서도.
- 터미널은 노트 탭에 딸림: 자기 view나 split을 만들지 않음. 노트와 vault의 파일을 바꾸지 않음 (「파일 실행」 전의 저장만).
- 네이티브 binary 없음: pty는 시스템이 가진 것으로.

## 목록

- `src/`: 플러그인 코드와 그 테스트(`*.test.ts`). `main.ts` 플러그인과 명령, `panes.ts` 탭마다의 터미널들과 키·초점, `pane.ts` 한 탭의 터미널 탭 줄과 크기, `session.ts` xterm.js 화면, `fonts.ts` 고정폭 글꼴 고르기, `shell.ts` 셸과 pty, `conpty.ts` Windows의 pty, `places.ts` 출력 속 파일 위치, `keys.ts` 설정에 적는 키, `settings.ts` 설정과 기본값, `settings-tab.ts` 설정 탭.
- `e2e/`: Obsidian 데스크톱 앱 안의 시험 (`obsidian.mjs` 앱을 띄우고 묻는 것, `terminal.mjs` 동작).
- `README.md`, `LICENSE`.
- `manifest.json`, `versions.json`: Obsidian 플러그인의 정보와 버전별 최소 Obsidian 버전.
- `styles.css`: 플러그인의 모양 (끝에 xterm.css 그대로).
- `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.mjs`, `eslint.config.mjs`: 빌드·검사 설정.
