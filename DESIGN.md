---
name: 띵즈 (Things)
description: 혼자 매일 쓰는 할 일·일정 앱. 흰 종이에 연필로 적은 목록처럼 조용하다.
colors:
  accent: "#1f6feb"
  accent-ink-dark: "#6ea8fe"
  star: "#f2b705"
  due: "#d93036"
  due-dark: "#ff6b6b"
  evening: "#7c8cf8"
  someday: "#c9a56a"
  done: "#34a853"
  outlook: "#8a8f98"
  bg: "#ffffff"
  bg-side: "#f5f5f7"
  bg-selected: "#e7effd"
  text: "#1d1d1f"
  text-2: "#58585d"
  text-3: "#6e6e73"
  line: "#e5e5ea"
  line-strong: "#d1d1d6"
  check: "#8e8e93"
  bg-dark: "#1c1c1e"
  bg-side-dark: "#232326"
  bg-card-dark: "#2a2a2d"
  text-dark: "#f2f2f7"
  text-2-dark: "#b4b4b9"
  text-3-dark: "#98989d"
  line-dark: "#38383b"
  line-strong-dark: "#48484a"
  primary-dark: "#ececf0"
  toast: "#2c2c2e"
  icon-blue: "#2f7bf6"
typography:
  display:
    fontFamily: "Pretendard Variable, Pretendard, -apple-system, BlinkMacSystemFont, Apple SD Gothic Neo, Segoe UI, Malgun Gothic, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Pretendard Variable, Pretendard, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.5
  title:
    fontFamily: "Pretendard Variable, Pretendard, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "Pretendard Variable, Pretendard, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0"
  label:
    fontFamily: "Pretendard Variable, Pretendard, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "Pretendard Variable, Pretendard, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
components:
  row:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "36px"
  row-selected:
    backgroundColor: "{colors.bg-selected}"
  checkbox:
    rounded: "{rounded.xs}"
    size: "16px"
  checkbox-checked:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.bg}"
  card:
    backgroundColor: "{colors.bg}"
    rounded: "{rounded.lg}"
    padding: "8px 10px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.bg}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "32px"
  button-ghost:
    textColor: "{colors.text-2}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "6px 10px"
  button-settings:
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "32px"
  chip:
    textColor: "{colors.text-2}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "24px"
  tag-pill:
    textColor: "{colors.text-2}"
    typography: "{typography.caption}"
    rounded: "{rounded.xs}"
    padding: "0 6px"
  side-item:
    textColor: "{colors.text}"
    typography: "{typography.title}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "32px"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "40px"
  popover:
    backgroundColor: "{colors.bg}"
    rounded: "{rounded.lg}"
    padding: "8px"
    width: "264px"
  magic-plus:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.bg}"
    rounded: "{rounded.full}"
    size: "52px"
  toast:
    backgroundColor: "{colors.toast}"
    textColor: "{colors.bg}"
    rounded: "{rounded.lg}"
    padding: "8px 8px 8px 16px"
---

# Design System: 띵즈 (Things)

## Overview

**Creative North Star: "흰 종이와 연필"**

띵즈의 화면은 흰 종이에 연필로 적은 목록이다. 글자와 체크박스가 전부이고, 장식은 없다. 화면 장치(카드, 팝오버, 시트, 도구 버튼)는 필요한 순간에만 그 자리에서 나타났다가 물러난다. 할 일은 화면을 옮기지 않고 제자리에서 카드로 펼쳐지고, 메모·체크리스트·태그·날짜는 쓸 때만 보인다.

위계는 색이 아니라 크기와 회색 세 단계로 만든다. 색은 뜻이 있을 때만 쓴다: 오늘의 노란 별, 임박하거나 지난 마감의 빨강, 오늘 저녁의 달, 선택과 실행의 파랑. 회사 일정은 회색으로 물러나 있다. 새로 더하는 요소도 같은 규칙을 따른다. 기본은 회색이고, 의미가 생길 때만 색을 얻는다.

밀도는 데스크톱에서 촘촘하고(36px 행, 15px 본문), 손가락으로 쓰는 화면에서는 넉넉하다(44px 행, 17px 본문). 한 벌의 웹 화면이지만 iPhone에서는 하단 시트와 안전 영역을, Windows에서는 키보드 조작과 포커스 링을 따른다. 기준 값은 `packages/web/src/ui/tokens.css`다.

**Key Characteristics:**

- 흰 바탕, 단색 글자, 1px 머리카락 선. 채운 면은 사이드바와 선택된 행뿐이다.
- 색은 의미 신호다. 한 화면에서 강조색이 차지하는 면적은 작다.
- 글꼴은 Pretendard 하나. 굵기는 400, 500, 600만 쓴다.
- 그림자는 떠 있는 것에만 쓴다(펼친 카드, 팝오버, 빠른 입력, 끌어 올린 행).
- 움직임은 짧고(0.14~0.22초) 상태 변화를 설명할 때만 쓴다.

## Colors

회색 사다리 위에 의미가 정해진 강조색 몇 개를 얹은 팔레트다. 라이트와 다크는 `prefers-color-scheme`을 따른다.

### Primary

- **연필 파랑** (`accent`): 선택, 체크된 체크박스, 포커스 링, 주요 버튼, 링크, 개인 일정의 왼쪽 선. 다크 모드에서 글자와 링크는 **밝은 연필 파랑** (`accent-ink-dark`)으로 바뀐다.
- 다크 모드의 주요 버튼은 파랑이 아니라 **밝은 회색** (`primary-dark`) 바탕에 어두운 글자다. 어두운 화면에 채도 높은 파란 면을 두지 않기 위해서다.

### Secondary

의미가 하나씩 고정된 신호색이다. 다른 용도로 빌려 쓰지 않는다.

- **별 노랑** (`star`): 오늘. 사이드바와 행의 별, 시간 블록의 왼쪽 선과 옅은 바탕(12% 혼합), 왼쪽 스와이프 "언제".
- **마감 빨강** (`due`, 다크는 `due-dark`): 임박하거나 지난 마감, 타임라인의 현재 시각 선, 삭제 같은 위험한 동작, 오류.
- **저녁 달** (`evening`): 오늘 저녁.
- **언젠가 모래** (`someday`): 언젠가 리스트.
- **완료 초록** (`done`): 동기화 정상 점.
- **회사 회색** (`outlook`): Outlook에서 가져온 회사 일정.

### Neutral

- **종이** (`bg`, 다크 `bg-dark`): 본문 바탕과 카드.
- **옆면** (`bg-side`, 다크 `bg-side-dark`): 사이드바, iPhone 홈의 리스트 묶음.
- **선택 물빛** (`bg-selected`): 선택된 행. 다크에서는 파랑을 바탕에 22% 섞는다.
- **먹** (`text`), **흐린 먹** (`text-2`), **연한 먹** (`text-3`): 글자 세 단계. 본문과 제목, 보조 설명, 메타 정보와 자리 표시 글자.
- **머리카락 선** (`line`), **굵은 선** (`line-strong`): 구분선과 입력 칸 테두리.
- **체크 테두리** (`check`): 빈 체크박스의 선.
- 호버는 색이 아니라 투명한 덧칠이다: 라이트 `rgba(0,0,0,0.035)`, 다크 `rgba(255,255,255,0.05)`.

### Named Rules

**색은 뜻이 있을 때만 규칙.** 새 요소의 기본색은 회색이다. 별 노랑, 마감 빨강, 저녁 달은 각각 오늘, 마감, 저녁이라는 뜻으로만 쓴다.

**붉어지지 않는 오늘 규칙.** 빨강은 임박·초과한 마감과 현재 시각 선에만 쓴다. 평범한 마감은 회색 "마감 금"이다.

**4.5:1 규칙.** 보조 글자도 놓인 바탕과 4.5:1을 지킨다. 선택된 행 위의 맥락 글자는 한 단계 진하게 올린다.

## Typography

**Display Font:** Pretendard Variable (대체: -apple-system, Apple SD Gothic Neo, Segoe UI, Malgun Gothic)
**Body Font:** 같은 글꼴
**Label/Mono Font:** 따로 없음. 숫자는 `font-variant-numeric: tabular-nums`로 자릿수를 맞춘다.

**Character:** 한글과 라틴 글자가 한 디자인 안에서 짝을 이루는 글꼴 하나를 모든 기기에서 쓴다. 문장 중간에 글꼴이 섞이지 않는다.

### Hierarchy

고정 단계는 12 / 13 / 14 / 15 / 16 / 17 / 20px이다.

- **Display** (600, 28px, 1.2, 자간 -0.01em): 페이지 제목. 터치 화면에서는 30px.
- **Headline** (600, 20px): 드물게 쓰는 큰 숫자와 강조. 예정 화면의 날짜 숫자는 24px.
- **Title** (600, 14px): 섹션 제목, 영역 이름, 사이드바 항목(400~500).
- **Body** (400, 15px, 1.5): 할 일 제목과 본문. 터치 화면에서는 17px.
- **Label** (400~500, 13px): 메타 정보, 마감, 칩, 버튼 글자. 터치 화면에서는 14px.
- **Caption** (400, 12px): 태그, 시각 눈금, 단축키 표시. 터치 화면에서는 13px.

### Named Rules

**12px 바닥 규칙.** 12px보다 작은 글자는 없다. 한글이 뭉개진다.

**600 천장 규칙.** Pretendard 한글은 무겁게 읽힌다. 굵기는 600까지만 쓰고 위계는 크기와 색으로 만든다.

**16px 입력 규칙.** 휴대폰의 입력 칸은 16px 이상이다. 그보다 작으면 iOS가 화면을 확대한다.

**단어 단위 줄바꿈 규칙.** 본문은 `word-break: keep-all`. 한글 단어 중간에서 줄을 바꾸지 않는다.

## Layout

- **데스크톱(900px 이상):** 왼쪽 248px 사이드바와 본문. 본문은 가운데 정렬된 최대 760px 한 단이고 안쪽 여백은 위 56px, 좌우 48px, 아래 120px이다.
- **휴대폰(899px 이하):** 사이드바가 사라지고 리스트 홈 화면과 "뒤로" 링크로 바뀐다. 좌우 여백 20px, 아래 140px(Magic Plus 자리). 팝오버와 메뉴는 하단 시트가 된다. `env(safe-area-inset-*)`를 지킨다.
- **좁은 휴대폰(599px 이하):** 행의 배지가 제목 아래 둘째 줄로 내려간다. 제목은 배지 때문에 잘리지 않고, 길면 두 줄까지 보인 뒤 말줄임표로 끝난다.
- **행 높이:** 데스크톱 36px, 터치 44px. 간격은 4의 배수(4, 8, 12, 16, 20, 24, 32px)를 쓴다.
- **매달린 호버:** 행은 좌우 -10px 마진과 10px 패딩을 가진다. 글자는 본문 가장자리에 맞고 호버 면만 여백으로 나온다.
- **터치 대상:** `pointer: coarse`에서 누르는 대상은 44px 이상이다. 그려진 크기는 그대로 두고 보이지 않는 영역으로 넓힌다.
- **시간 격자:** 주간 뷰는 44px 시각 열과 7개 날짜 열(최소 84px), 한 시간 40px. 좁으면 가로로 스크롤한다.

## Elevation & Depth

기본은 평면이다. 구역은 1px 선과 옅은 면으로 나누고, 그림자는 종이 위로 떠오른 것에만 쓴다.

### Shadow Vocabulary

- **카드** (`0 1px 2px rgba(0,0,0,.04), 0 6px 24px rgba(0,0,0,.08)`): 펼친 할 일 카드, 팝오버, 빠른 입력, 파인더, 선택 막대, 끌어 올린 행.
- **Magic Plus** (`0 1px 2px rgb(0 0 0 / 0.12), 0 8px 24px rgb(0 0 0 / 0.16)`): 떠 있는 추가 버튼.
- **토스트** (`0 8px 24px rgba(0,0,0,.2)`): 실행 취소 토스트.
- **하단 시트** (`0 -8px 32px rgba(0,0,0,0.18)`): 휴대폰의 시트. 뒤에 28% 검정 스크림을 깐다.

### Named Rules

**평면이 기본 규칙.** 가만히 있는 것에는 그림자가 없다. 그림자는 "지금 떠 있다"는 상태를 뜻한다.

**다크는 선으로 규칙.** 다크 모드에서는 그림자가 잘 보이지 않으므로 떠 있는 면에 1px 선을 함께 준다.

## Shapes

모서리는 부드럽지만 둥글둥글하지 않다. 크기에 따라 반지름이 커진다.

- **4px:** 체크박스, 태그, 포커스 링, 키 표시.
- **6px:** 칩, 팝오버 항목, 달력 날짜, 작은 버튼.
- **8px:** 행, 사이드바 항목, 버튼, 입력 칸(기본 `--radius`).
- **12px:** 카드, 팝오버, 설정 묶음, 토스트.
- **16px:** 빠른 입력 창, 선택 막대, 하단 시트의 위쪽 모서리.
- **원:** Magic Plus, 체크리스트 체크, 요일 토글, 동기화 점.

체크박스는 네모(할 일)와 동그라미(체크리스트 항목)로 구분한다. 타임라인 항목은 왼쪽 3px 색 선과 `4px 8px 8px 4px` 모서리를 가진다. 이 선의 색이 종류를 말한다(개인 일정 파랑, 시간 블록 노랑, 회사 일정 회색). 아이콘은 24px 격자에 1.8px 둥근 선으로 그리고 `currentColor`를 따른다. 별과 달만 채운 모양이다.

## Components

### Rows (할 일 행)

제목이 내용이다. 나머지는 물러난다.

- **모양:** 높이 36px(터치 44px), 반지름 8px, 체크박스와 제목 사이 10px.
- **상태:** 호버는 옅은 덧칠, 선택은 선택 물빛 바탕, 키보드 포커스는 안쪽 2px 파란 외곽선. 완료된 행의 제목은 연한 먹.
- **메타:** 별, 달, 태그, 마감, 프로젝트 이름은 13px 연한 먹으로 오른쪽에 둔다. 폭이 좁으면 프로젝트 이름이 먼저 사라진다.
- **제스처(휴대폰):** 오른쪽 스와이프는 파란 "선택", 왼쪽 스와이프는 노란 "언제". 길게 눌러 끌면 카드 그림자와 함께 들린다.

### Checkbox

- **모양:** 16px 네모(터치 20px), 1.5px 회색 선, 반지름 4px. 체크리스트용은 13px 원.
- **체크됨:** 파란 면에 흰 체크. 체크는 0.6배에서 커지며 0.15~0.2초에 나타난다. 취소된 항목은 회색 면.
- **누르는 영역:** 보이는 크기보다 넓다(데스크톱 24px, 터치 45px).

### Cards (펼친 할 일)

- **모양:** 반지름 12px, 카드 그림자, 종이 바탕. 다크에서는 1px 선 추가.
- **구성:** 제목(500), 메모(14px 흐린 먹), 체크리스트(1px 선으로 구분), 아래쪽에 칩과 도구 버튼.
- **행동:** 행이 제자리에서 카드로 펼쳐진다. 화면을 옮기지 않는다.

### Buttons

- **주요 버튼:** 높이 32px, 반지름 8px, 파란 면에 흰 글자(다크는 밝은 회색 면에 어두운 글자). 호버는 12% 어둡게. 터치에서는 44px.
- **조용한 버튼(ghost):** 면이 없고 13px 흐린 먹 글자. 호버에서 옅은 덧칠과 먹색 글자.
- **설정 버튼:** 옅은 면과 안쪽 1px 선. 위험한 동작은 글자만 빨강.
- **아이콘 버튼:** 32px(터치 44px) 칸, 반지름 8px, 흐린 먹.
- **Magic Plus:** 52px 원, 오른쪽 아래에 떠 있다. 탭하면 새 할 일, 끌어다 놓으면 그 자리에 삽입한다.

### Chips & Tags

- **칩:** 높이 24px(터치 32px), 반지름 6px, 옅은 덧칠 바탕, 13px 흐린 먹. 임박한 마감 칩은 글자만 빨강.
- **제안 칩:** 바탕 없이 안쪽 1px 선.
- **태그:** 1px 테두리, 반지름 4px, 12px 글자. 채운 면이 없다.
- **태그 필터:** 한 줄로 가로 스크롤한다. 켜진 칩은 파란 글자(먹을 12% 섞어 4.5:1)와 10% 파란 바탕. 오늘 화면에서는 타임라인 아래, 할 일 목록 바로 위에 둔다(할 일만 거른다).

### Inputs

- **제자리 입력:** 제목, 머리글, 메모는 테두리 없는 투명한 칸이다. 종이에 바로 적는 느낌을 지킨다. 포커스는 35% 파란 2px 고리.
- **칸이 있는 입력(설정, 팝오버):** 높이 40px, 반지름 8px, 1px 굵은 선. 포커스에서 테두리가 파랑이 되고 18% 파란 3px 고리가 생긴다. 오류는 빨간 테두리.

### Navigation

- **사이드바:** 248px, 옆면 바탕, 오른쪽 1px 선. 항목은 높이 32px, 14px 글자, 18px 아이콘. 아이콘은 연한 먹이고 오늘의 별만 색을 가진다. 현재 페이지는 6% 검정 덧칠과 500 굵기. 개수는 오른쪽 끝에 13px 연한 먹.
- **휴대폰 홈:** 항목 높이 44px, 17px 글자, 12px 반지름의 묶음으로 나눈다.
- **파인더:** 폭 520px, 반지름 12px, 위쪽에 테두리 없는 17px 입력 칸. 고른 항목은 14% 파란 바탕.

### Popovers & Sheets

- **데스크톱:** 폭 264px, 반지름 12px, 1px 선과 카드 그림자, 항목 높이 32px.
- **휴대폰:** 같은 내용이 하단 시트로 바뀐다. 위쪽 모서리 16px, 항목 44px, 0.22초에 24px 아래에서 올라온다.

### Timeline (시그니처)

- 시각 눈금은 60% 농도의 머리카락 선과 12px 연한 먹 숫자다.
- 현재 시각은 2px 빨간 선과 8px 점.
- 항목은 왼쪽 3px 색 선으로 종류를 말한다. 회사 일정은 회색 선과 옅은 덧칠, 시간 블록은 노란 선과 12% 노란 바탕, 개인 일정은 파란 선.
- 시간 블록은 끌어서 옮길 수 있고, 들리면 카드 그림자와 파란 외곽선이 생긴다. 끝낸 블록은 55% 불투명도에 취소선.
- 빈 시간은 글자 없이 점선 틈으로만 보이고, 길수록 높아진다(1시간 12px, 한 시간마다 6px씩, 최대 36px). 회사 일정의 덧칠은 불투명해서 시각 눈금이 제목을 지나지 않는다.
- 오늘 화면에서 이미 끝난 항목은 제목과 시각이 연한 먹이 된다. 색 선은 그대로 둔다.
- 시간 블록을 놓거나 옮겨서 다른 일정과 겹치면 알림에 "· 14:00 임원 보고 일정과 겹칩니다"를 덧붙인다.

### Toast

어두운 면(`toast`)에 흰 글자, 반지름 12px, 화면 아래 가운데. 실행 취소 같은 동작 글자는 밝은 파랑이다.

### Motion

기본 가속은 `cubic-bezier(0.2, 0.8, 0.2, 1)`, 길이는 0.14~0.22초다. 나타남은 6~10px 이동과 투명도 변화, 사라짐은 높이가 0으로 접힌다. 체크한 할 일은 잠깐 머물렀다 사라져 되돌릴 여유를 준다. `prefers-reduced-motion`이면 모든 애니메이션과 전환을 끈다.

## Do's and Don'ts

### Do:

- **Do** 새 요소를 회색으로 시작한다. 색은 뜻(오늘, 마감, 저녁, 선택)이 있을 때만 준다.
- **Do** 위계를 크기와 `text` / `text-2` / `text-3` 세 단계로 만든다.
- **Do** `tokens.css`의 변수를 쓴다. 색, 글자 크기, 반지름, 그림자를 새로 만들지 않는다.
- **Do** 터치 대상을 44px 이상으로 하고, 휴대폰 입력 칸은 16px 이상으로 한다.
- **Do** 휴대폰에서는 팝오버 대신 하단 시트를 쓰고 안전 영역을 지킨다.
- **Do** 모든 조작에 `:focus-visible` 포커스 링(2px 파랑)과 `aria-label`을 준다.
- **Do** 숫자(시각, 날짜, 개수)에 `tabular-nums`를 쓴다.
- **Do** 라이트와 다크를 함께 확인한다. 다크에서 떠 있는 면에는 1px 선을 더한다.

### Don't:

- **Don't** 오늘 화면을 빽빽하거나 붉게 만든다. 빨강은 임박·초과한 마감과 현재 시각 선에만 쓴다.
- **Don't** 별 노랑, 저녁 달, 마감 빨강을 장식이나 다른 뜻으로 쓴다.
- **Don't** 12px보다 작은 글자, 600보다 굵은 글자, Pretendard 외의 글꼴을 쓴다.
- **Don't** 가만히 있는 요소에 그림자를 준다. 그림자는 떠 있는 것의 표시다.
- **Don't** 할 일을 열 때 화면을 옮긴다. 제자리에서 카드로 펼친다.
- **Don't** 다크 모드에 채도 높은 파란 면을 크게 둔다. 주요 버튼은 밝은 회색이다.
- **Don't** 상태 변화를 설명하지 않는 애니메이션을 넣는다. 0.22초를 넘기지 않는다.
- **Don't** 제자리 입력 칸에 테두리나 바탕을 더한다.
