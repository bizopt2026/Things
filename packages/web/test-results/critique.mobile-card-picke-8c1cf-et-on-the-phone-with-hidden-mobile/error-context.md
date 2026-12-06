# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: critique.mobile.spec.ts >> card pickers open as a full-width sheet on the phone, with + hidden
- Location: e2e/critique.mobile.spec.ts:23:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 0
Received: 5
```

# Page snapshot

```yaml
- main [ref=f1e4]:
  - generic [ref=f1e5]:
    - link "목록으로" [ref=f1e6] [cursor=pointer]:
      - /url: /
      - text: 목록
    - heading "수신함" [level=1] [ref=f1e13]
    - list [ref=f1e15]:
      - listitem [ref=f1e16]:
        - group "할 일 편집" [ref=f1e17]:
          - generic [ref=f1e18]:
            - checkbox "폰 카드 완료" [ref=f1e19] [cursor=pointer]
            - textbox "할 일 제목" [ref=f1e22]:
              - /placeholder: 새 할 일
              - text: 폰 카드
          - textbox "메모" [ref=f1e24]
          - toolbar "속성" [ref=f1e26]:
            - button "태그" [ref=f1e27] [cursor=pointer]
            - button "체크리스트" [ref=f1e31] [cursor=pointer]
            - button "언제" [active] [ref=f1e35] [cursor=pointer]
            - button "마감" [ref=f1e39] [cursor=pointer]
            - button "반복" [ref=f1e42] [cursor=pointer]
            - button "시간 잡기" [ref=f1e47] [cursor=pointer]
          - dialog "언제" [ref=f1e53]:
            - 'textbox "언제? 예: 내일, 금, 다음주 월" [ref=f1e54]'
            - generic [ref=f1e55]:
              - button "오늘" [ref=f1e56] [cursor=pointer]
              - button "오늘 저녁" [ref=f1e59] [cursor=pointer]
              - button "내일" [ref=f1e62] [cursor=pointer]
              - button "이번 주말" [ref=f1e66] [cursor=pointer]
              - button "다음 주" [ref=f1e70] [cursor=pointer]
            - generic [ref=f1e74]:
              - generic [ref=f1e75]:
                - button "이전 달" [ref=f1e76] [cursor=pointer]: ‹
                - button "다음 달" [ref=f1e77] [cursor=pointer]: ›
              - generic [ref=f1e78]:
                - generic [ref=f1e79]: 2026년 12월
                - grid [ref=f1e80]:
                  - generic [ref=f1e81]: 월
                  - generic [ref=f1e82]: 화
                  - generic [ref=f1e83]: 수
                  - generic [ref=f1e84]: 목
                  - generic [ref=f1e85]: 금
                  - generic [ref=f1e86]: 토
                  - generic [ref=f1e87]: 일
                  - button "12월 1일" [disabled] [ref=f1e89]: "1"
                  - button "12월 2일" [disabled] [ref=f1e90]: "2"
                  - button "12월 3일" [disabled] [ref=f1e91]: "3"
                  - button "12월 4일" [disabled] [ref=f1e92]: "4"
                  - button "12월 5일" [disabled] [ref=f1e93]: "5"
                  - button "12월 6일" [disabled] [ref=f1e94]: "6"
                  - button "12월 7일" [ref=f1e95] [cursor=pointer]: "7"
                  - button "12월 8일" [ref=f1e96] [cursor=pointer]: "8"
                  - button "12월 9일" [ref=f1e97] [cursor=pointer]: "9"
                  - button "12월 10일" [ref=f1e98] [cursor=pointer]: "10"
                  - button "12월 11일" [ref=f1e99] [cursor=pointer]: "11"
                  - button "12월 12일" [ref=f1e100] [cursor=pointer]: "12"
                  - button "12월 13일" [ref=f1e101] [cursor=pointer]: "13"
                  - button "12월 14일" [ref=f1e102] [cursor=pointer]: "14"
                  - button "12월 15일" [ref=f1e103] [cursor=pointer]: "15"
                  - button "12월 16일" [ref=f1e104] [cursor=pointer]: "16"
                  - button "12월 17일" [ref=f1e105] [cursor=pointer]: "17"
                  - button "12월 18일" [ref=f1e106] [cursor=pointer]: "18"
                  - button "12월 19일" [ref=f1e107] [cursor=pointer]: "19"
                  - button "12월 20일" [ref=f1e108] [cursor=pointer]: "20"
                  - button "12월 21일" [ref=f1e109] [cursor=pointer]: "21"
                  - button "12월 22일" [ref=f1e110] [cursor=pointer]: "22"
                  - button "12월 23일" [ref=f1e111] [cursor=pointer]: "23"
                  - button "12월 24일" [ref=f1e112] [cursor=pointer]: "24"
                  - button "12월 25일" [ref=f1e113] [cursor=pointer]: "25"
                  - button "12월 26일" [ref=f1e114] [cursor=pointer]: "26"
                  - button "12월 27일" [ref=f1e115] [cursor=pointer]: "27"
                  - button "12월 28일" [ref=f1e116] [cursor=pointer]: "28"
                  - button "12월 29일" [ref=f1e117] [cursor=pointer]: "29"
                  - button "12월 30일" [ref=f1e118] [cursor=pointer]: "30"
                  - button "12월 31일" [ref=f1e119] [cursor=pointer]: "31"
            - generic [ref=f1e120]:
              - button "언젠가" [ref=f1e121] [cursor=pointer]
              - button "시간 잡기" [ref=f1e125] [cursor=pointer]
            - button "날짜 지우기" [ref=f1e130] [cursor=pointer]
```

# Test source

```ts
  1  | import { test, expect, type Page } from '@playwright/test';
  2  | import { freshApp } from './helpers';
  3  | 
  4  | /** A real finger tap: touch events, so the browser also sends its follow-up mouse events. */
  5  | async function fingerTap(page: Page, name: string) {
  6  |   const box = (await page.getByRole('button', { name }).boundingBox())!;
  7  |   await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  8  |   await page.waitForTimeout(400);
  9  | }
  10 | 
  11 | test('tapping + on Home opens quick entry and it stays open', async ({ page }) => {
  12 |   await freshApp(page, '/');
  13 |   await fingerTap(page, '새 할 일 추가');
  14 |   await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible();
  15 | });
  16 | 
  17 | test('tapping + in a list opens a new card with its title ready to type', async ({ page }) => {
  18 |   await freshApp(page, '/inbox');
  19 |   await fingerTap(page, '새 할 일 추가');
  20 |   await expect(page.getByRole('textbox', { name: '제목' })).toBeFocused();
  21 | });
  22 | 
  23 | test('card pickers open as a full-width sheet on the phone, with + hidden', async ({ page }) => {
  24 |   await freshApp(page, '/inbox');
  25 |   await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; a.createTodo(store, { title: '폰 카드' }); })()`);
  26 |   await page.getByText('폰 카드').tap();
  27 |   await expect(page.getByRole('button', { name: '새 할 일 추가' })).toBeHidden();
  28 |   await page.getByRole('button', { name: '언제' }).tap();
  29 |   const box = (await page.getByRole('dialog', { name: '언제' }).boundingBox())!;
  30 |   const vw = page.viewportSize()!;
  31 |   expect(box.x).toBeGreaterThanOrEqual(0);
  32 |   expect(box.x + box.width).toBeLessThanOrEqual(vw.width + 0.5);
  33 |   expect(box.y + box.height).toBeLessThanOrEqual(vw.height + 0.5);
  34 |   const small = await page.evaluate(() => [...document.querySelectorAll('.popover button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44; }).length);
> 35 |   expect(small).toBe(0);
     |                 ^ Error: expect(received).toBe(expected) // Object.is equality
  36 | });
  37 | 
```