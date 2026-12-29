---
type: meta
---

## 규칙

- 고친 뒤 Obsidian 안에서도 확인 (`e2e/terminal.mjs`, 모양과 크기는 `sizes.mjs`, 높이의 움직임은 `smooth.mjs`, 출력과 셸은 `stress.mjs`), 바꾼 동작의 확인을 더함. 셸이나 키를 바꾸면 Windows에서도, 셸은 `npm test`도 Linux에서 (Debian과 Ubuntu, GitHub의 `ubuntu-latest`인 판까지: 판마다 `script`와 `tty`가 다름).
- 터미널은 노트 탭에 딸림: 자기 view나 split을 만들지 않음. 노트와 vault의 파일을 바꾸지 않음 (「파일 실행」 전의 저장만).
- 네이티브 binary 없음: pty는 시스템이 가진 것으로.

## 목록

- `src/`: 플러그인 코드와 그 테스트(`*.test.ts`). `main.ts` 플러그인과 명령, `panes.ts` 탭마다의 터미널들과 키·초점, `pane.ts` 한 탭의 터미널 탭 줄, 높이와 끌기, `motion.ts` 높이가 부드럽게 옮겨 가는 움직임, `session.ts` xterm.js 화면, `fonts.ts` 고정폭 글꼴, 줄 높이, 두 칸 글자(한글, 한자, 이모지)의 크기, `signs.ts` 칸보다 넓은 기호가 뒤의 글자와 겹치지 않게 함, `colors.ts` 테마의 색, `find-bar.ts` 찾기 칸, `finder.ts` 찾은 곳의 표시와 이동, `find.ts` 줄에서 말 찾기, `lines.ts` 화면의 줄과 칸, `limits.ts` 출력 속 큰 수의 제한, `shell.ts` 셸과 pty, `conpty.ts` Windows의 pty, `places.ts` 출력 속 파일 위치, `urls.ts` 출력 속 웹 주소, `chosen.ts` 노트에서 고른 글, `closed.ts` Obsidian이 다시 열 수 있는 닫은 탭, `dropped.ts` 끌어다 놓은 파일, `electron.d.ts` 쓰는 Electron 기능의 형, `woff2.d.ts` 글꼴 파일의 형, `keys.ts` 누른 키 맞추기, `hotkeys.ts` 명령의 키 (Obsidian의 Hotkeys에서 정한 것, 노트에서 다른 것에 넘기기, 옛 설정의 키 옮기기), `settings.ts` 설정과 기본값, `settings-tab.ts` 설정 탭.
- `font/`: 플러그인에 넣는 한글 글꼴 (`hangul.woff2` D2Coding의 한글만, `hangul.py` 만드는 스크립트, `OFL.txt` 라이선스).
- `e2e/`: Obsidian 데스크톱 앱 안의 시험 (`obsidian.mjs` 앱을 띄우고 묻는 것, `terminal.mjs` 동작, `sizes.mjs` 크기·배율·글꼴, `smooth.mjs` 높이를 바꿀 때의 매끄러움, `stress.mjs` 많은 출력과 남는 프로세스).
- `README.md`, `LICENSE`.
- `manifest.json`, `versions.json`: Obsidian 플러그인의 정보와 버전별 최소 Obsidian 버전.
- `styles.css`: 플러그인의 모양 (끝에 xterm.css 그대로).
- `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.mjs`, `eslint.config.mjs`: 빌드·검사 설정.
