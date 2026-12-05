# MAYA // TRAINING PROTOCOL — Website Phase 2

Website tĩnh tiếng Việt dạy Maya 2023 từ Beginner → Senior.

- **Live:** <https://maidat09062008-oss.github.io/maya-training-protocol/>
- **Repo:** <https://github.com/maidat09062008-oss/maya-training-protocol>
- **Bản deploy:** `06-build/pages/` (chỉ gồm `index.html`, `assets/`, `data/`, `.nojekyll`)

## Chạy local

```powershell
cd D:\MAYA-cho-nguoi-moi-bat-dau\04-website
node serve.mjs
```

Mở <http://127.0.0.1:5173>.

Node portable: `D:\MAYA-cho-nguoi-moi-bat-dau\08-tools\node\node.exe`.

## Cấu trúc

```
index.html            # shell
assets/styles.css     # HUD theme
assets/app.js         # router + views
data/meta.json        # số lượng dữ liệu
data/commands.json    # 5207 lệnh
data/hotkeys.json     # 437 phím tắt
data/menus.json       # 1848 menu item có label thật
data/lessons.json     # lộ trình + bài học
data/quizzes.json     # quiz kiểm tra nhanh từng bài
data/sources.json     # nguồn tham khảo đã kiểm link
data/glossary.json    # thuật ngữ Anh–Việt
serve.mjs             # server localhost
```

## Cập nhật dữ liệu tra cứu

```powershell
python D:\MAYA-cho-nguoi-moi-bat-dau\08-tools\build_site_data.py
```

Đọc `01-survey/maya-dump/{commands,hotkeys,menus}.json` và ghi lại `data/`.
Không ghi đè `lessons.json` / `glossary.json`.

## Kiểm tra dữ liệu

```powershell
python D:\MAYA-cho-nguoi-moi-bat-dau\08-tools\check_content.py
python D:\MAYA-cho-nguoi-moi-bat-dau\08-tools\check_quizzes.py
python D:\MAYA-cho-nguoi-moi-bat-dau\08-tools\check_sources.py
python D:\MAYA-cho-nguoi-moi-bat-dau\08-tools\check_sources.py --check-urls  # cần mạng
```

## Tính năng học tập

- Mỗi bài có quiz 3 câu, chấm điểm ngay trên trình duyệt; điểm cao nhất lưu tại
  `maya2023.quiz.v1`. Đạt khi đúng ít nhất 2/3 câu.
- Trang Tổng quan có nút **XUẤT TIẾN ĐỘ** / **NHẬP TIẾN ĐỘ** để backup hoặc
  chuyển tiến độ + điểm quiz sang thiết bị khác bằng file JSON. Nhập sẽ merge:
  giữ điểm quiz cao nhất và không xoá tiến độ đang có; file sai bị từ chối.
- Nút **RESET TIẾN ĐỘ** xoá toàn bộ tiến độ và điểm quiz sau khi xác nhận.
- Mỗi bài có khối nguồn tham khảo lọc từ `data/sources.json` (73 nguồn Autodesk
  đã kiểm HTTP 200 ngày 2026-12-05), sắp xếp A→B→C; link mở tab mới.

## Deploy miễn phí

Site đã deploy lên GitHub Pages:
<https://maidat09062008-oss.github.io/maya-training-protocol/>.

Bản nguồn để deploy nằm ở `06-build/pages/` (không gồm `serve.mjs` và demo cũ).
Cập nhật: copy file thay đổi vào `06-build/pages/`, commit và push nhánh `main`;
GitHub Pages tự build lại.

Có thể deploy tương tự lên **Cloudflare Pages** (Direct Upload, build command để trống,
output `/`) nếu cần. Dùng hash router (`#/...`) nên không cần cấu hình rewrite.

## Giới hạn hiện tại

- 15 bài học đầy đủ (6 Beginner + 4 Intermediate + 3 Advanced + 2 Senior).
- Nguồn tham khảo hiện toàn bộ là tài liệu tiếng Anh của Autodesk (Maya 2023 + Arnold);
  chưa có nguồn tiếng Việt.
- Tiến độ lưu `localStorage` theo trình duyệt, không đồng bộ giữa thiết bị.
- Không backend, không tài khoản, không tracking.
- Nội dung chưa được chuyên gia Maya QA thực tế; nên rà lại trước khi dùng để dạy.
