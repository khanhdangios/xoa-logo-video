# Xóa logo video

Công cụ web tiếng Việt để xử lý logo Gemini bán trong suốt, cố định trên video MP4. Công cụ chạy trong trình duyệt và xuất MP4 theo kích thước khung hình gốc. File video được xử lý trên thiết bị.

## Chạy trên máy

Từ thư mục repo, chạy:

```sh
python3 -m http.server 8000 --directory dist
```

Mở http://localhost:8000 trong Chrome hoặc Edge có hỗ trợ WebCodecs và xuất H.264. Có thể triển khai thư mục `dist/` lên dịch vụ lưu trữ tệp tĩnh dùng HTTPS.

## Sử dụng

1. Chọn video MP4 tối đa 200 MB. Video có âm thanh cần sử dụng AAC.
2. Đặt vùng chọn vừa biểu tượng và chọn khung mẫu có nền phẳng sau logo.
3. Bấm **Xử lý video**, xem lại kết quả rồi chọn **Tải MP4**.

Mã thư viện Mediabunny và giấy phép đi kèm nằm trong `dist/`.
