# 목표
로컬 AI 대화·그림·만화 제작·그림 학습을 한곳에서 하는 개인용 Windows 프로그램 "큐쳇"(QwenChat)

# 경로
- 서버: `server.py` (파이썬 표준 라이브러리만). `# ----------` 구역 제목으로 위치 찾기. 트레이: `tray.py`
- 화면: `web\` (대화 app.js, 만화 comic*.js, 학습 train.*)
- 사용자 데이터: `data\` (chats, comics, images). 엔진 설정: `data\engines.json`
- 로그: `data\strata.log`, `data\image.log`, `data\train.log`
- 외부: 이미지 모델·LoRA `G:\qwen-image`, Strata `G:\qwen4-strata`, Ollama 127.0.0.1:11434

# 다중 폴더 지원
- 각 대화는 폴더 1개 이상 연결 가능 (문자열 또는 리스트)
- 상대 경로는 파일이 실제 있는 첫 번째 폴더에서 해석
- 절대 경로는 어느 연결 폴더 안이면 허용, 밖은 차단
- 폴더 메뉴에서 "폴더 추가…" 또는 "경로 직접 입력…"으로 추가, 눌러서 제거
- 최근 폴더 목록에서 눌러서 빠르게 추가 가능

# 명령 모두 허용
- `run_command` 승인창에 "이 대화의 명령 모두 허용" 버튼
- 한 번 누르면 `*cmd` 키로 이 대화의 모든 명령 자동 허용 (다시 확인 안 함)
- 대화별로 따로 설정됨

# 정한 것
- **모든 수정 후 릴리즈 기록**: `UPDATELOG.md`에 변경 내용 추가 → `server.py`의 `VERSION`과 `web/app.js`의 `latest` 버전 갱신 → `README.md`의 현재 버전 갱신 → 커밋·푸시 후 같은 이름의 git 태그. 이걸 빼먹으면 최신인지 구분 못 함
- 서버에 외부 패키지를 추가하지 않기
- 만화 최우선 과제: 컷마다 얼굴과 옷이 바뀌는 문제. 등장인물 카드를 모든 컷에 똑같이 적용
- 만화용 오픈소스는 상업적 이용이 가능한 것을 우선

# 확인 방법
1. 켜져 있는 큐쳇을 트레이에서 끄고 `start.bat`으로 소스 실행 → http://127.0.0.1:8765 에서 바꾼 기능 확인
2. 오류가 나면 관련 로그의 마지막 50줄만 보기
3. 확인 후 `build.bat` → 이 폴더의 `QwenChat.exe`와 `_internal`이 바뀜 (data는 그대로)
4. `build.bat`은 이미 설치된 PyInstaller를 찾고, 없으면 새로 받음 (인터넷 필요)

# 하지 말 것
- `_internal`, `backup_*`, `web\vendor`, `data\images`, `data\comics`, 모델 폴더 읽거나 검색하기
- `server.py`, `app.js`, `comic.js`, `comic-tools.js` 통째로 읽기. 검색 후 필요한 부분만
- `data`와 `train`의 사용자 그림·대화 지우거나 덮어쓰기
- 묻지 않고 새 backup 폴더 만들기
