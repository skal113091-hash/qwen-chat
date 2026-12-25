# 큐쳇 (QwenChat)

내 컴퓨터에서 돌아가는 로컬 AI 대화 앱입니다. 대화가 인터넷으로 나가지 않고, 받은 모델로 채팅·그림·만화를 만듭니다.

## 주요 기능

- **로컬 대화**: Ollama 모델과 내장 Qwen4(strata) 엔진 지원. 사고(thinking) 표시, 도구 호출(파일 읽기/쓰기/검색, 명령 실행, 웹 검색)
- **그림**: Anima Turbo 등 그림 모델 생성, 그림 학습(로라)으로 내 화풍·캐릭터 만들기
- **만화**: 대화에서 인물·줄거리를 뽑아 만화 만들기, Krita 연동
- **정리**: `/compact`로 대화를 요약해 이어 가기, 대화 검색·내보내기, 프로젝트별 지침
- **설정**: 모델·컨텍스트 길이·온도·시스템 지침, 글꼴 선택(기본/한글 폰트/만화 폰트)

## 실행

- 바로 실행: `QwenChat.exe` (빌드본) 또는 `start.bat` (소스, 파이썬 필요)
- 빌드: `build.bat` → PyInstaller로 `QwenChat.exe`와 `_internal/` 생성
- 기본 주소: `http://127.0.0.1:8765` (포트는 `QWEN_CHAT_PORT` 환경 변수로 변경)

## 데이터

모든 대화·설정·그림은 `data/` 폴더에 저장됩니다. (`data/chats`, `data/settings.json`, `data/images` 등)

## 버전 확인

- 현재 버전: **v1.1.0** (`server.py`의 `VERSION`, 앱 `GET /api/state`의 `version`)
- 변경 내역: [UPDATELOG.md](UPDATELOG.md)
- 저장소: <https://github.com/skal113091-hash/Qchat> (private)

릴리즈를 올릴 때 순서: ① `UPDATELOG.md`에 버전 추가 ② `server.py`의 `VERSION` 갱신 ③ 커밋·푸시 후 같은 이름의 git 태그 생성.