# 글 커미션 아카이브 v1.3 (아이패드용)

PDF로 올린 글을 웹에서 읽고, 드래그해서 복사하고, 문장을 발췌해 둘 수 있는 백업 사이트예요.
아이패드에서도 올리기 쉽게 **파일을 한 폴더에 모두** 모아 뒀어요.

## 파일 구성
```
index.html   ← 페이지 뼈대
works.js     ← ★ 사이트 제목 + 작품 목록 (여기만 고치면 됨)
style.css    ← 디자인
app.js       ← 동작
work-01.pdf  ← 글 PDF
work-02.pdf
```
PDF 뷰어 엔진(PDF.js)은 인터넷에서 불러오기 때문에 따로 올릴 필요가 없어요.

## 아이패드로 처음 올리기
1. **압축 풀기**: 파일 앱에서 ZIP을 한 번 탭 → 같은 이름의 폴더가 생겨요.
2. **저장소 만들기**: Safari에서 github.com → 오른쪽 위 `+` → `New repository` → 이름 입력, **Public** 선택 → `Create repository`
3. **파일 올리기**: 만든 저장소 화면의 `uploading an existing file` 링크(또는 `Add file → Upload files`) → `choose your files` → `파일 보기`(찾아보기) → 압축 푼 폴더로 이동 → 오른쪽 위 `선택` → 파일 전부 선택 → `열기`
4. 아래로 내려 `Commit changes` 누르기
5. **사이트 켜기**: 저장소 위쪽 `Settings` → 왼쪽(또는 메뉴) `Pages` → Branch를 `main`, 폴더 `/ (root)` → `Save`
6. 1~2분 뒤 `https://아이디.github.io/저장소이름/` 에서 확인

## 아이패드로 제목·정보 고치기
1. 저장소에서 `works.js` 탭 → 오른쪽 위 연필(✎) 아이콘
2. `"제목을 입력하세요 (1)"` 같은 부분을 원하는 내용으로 바꾸기 (따옴표 `"` 는 지우지 마세요)
3. `Commit changes…` → `Commit changes`

## 새 글 추가하기
1. PDF 파일 이름을 **영문/숫자**로 바꿔요 (파일 앱에서 길게 눌러 `이름 변경`). 예: `work-03.pdf`
2. 저장소에서 `Add file → Upload files`로 PDF 올리기 → `Commit changes`
3. `works.js`를 연필로 열어서 목록 맨 아래 예시(`//`로 시작하는 부분)를 참고해 한 덩어리 추가
   - `file:` 에는 올린 PDF 이름을 그대로 적기 → `file: "work-03.pdf",`

## 알아두면 좋은 점
- 아이패드에서 글을 길게 눌러 선택하면 아래쪽에 **[복사] [발췌]** 메뉴가 떠요.
- 발췌는 **보는 사람 각자의 브라우저**에만 저장돼요. 남기고 싶으면 발췌함의 **TXT 저장**을 쓰세요.
- GitHub Pages는 **공개 사이트**예요. 주소를 아는 사람은 누구나 볼 수 있고 PDF도 받을 수 있어요.
- 스캔본·이미지로 된 PDF는 글자가 없어서 드래그가 안 돼요. 한글·워드·구글 문서에서 "PDF로 저장"한 파일은 괜찮아요.
- 한글(HWP) PDF는 단어 중간에서도 줄이 끊겨서, 복사할 때 띄어쓰기를 추측해서 이어 붙여요. 가끔 틀릴 수 있어요.

## 사용한 오픈소스
- [PDF.js](https://github.com/mozilla/pdf.js) v6.2.108 (Apache License 2.0), jsDelivr CDN으로 불러옴
