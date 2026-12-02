# chat-app-bc

Ứng dụng nhắn tin 1-1 thời gian thực, viết bằng **Expo (React Native) + Firebase**. Chạy được trên Android, iOS và Web.

## Chức năng

- Đăng ký, đăng nhập, quên mật khẩu, đăng xuất; tự nhớ phiên đăng nhập
- Tìm người dùng theo tên/email; danh bạ những người đã nhắn tin
- Nhắn tin văn bản và gửi hình ảnh theo thời gian thực
- Trạng thái đang gõ, đã xem, online/offline (có thể ẩn trạng thái online)
- Ghim, tắt thông báo, xóa cuộc trò chuyện; lọc chưa đọc / đã ghim
- Phân trang tin nhắn (20 tin/lần) và cache tin nhắn trên máy
- Thông báo đẩy khi có tin mới, bấm vào mở đúng phòng chat
- Giao diện sáng/tối, đổi ảnh đại diện và tên hiển thị

## Công nghệ

| Thành phần | Dùng gì |
|---|---|
| Framework | Expo SDK 58, React Native, TypeScript |
| Điều hướng | React Navigation (Native Stack + Bottom Tabs) |
| Đăng nhập | Firebase Authentication (Email/Password) |
| Cơ sở dữ liệu | Cloud Firestore (realtime với `onSnapshot`) |
| Lưu ảnh | Cloudinary |
| Thông báo đẩy | expo-notifications + Expo Push API |
| Lưu cục bộ | AsyncStorage |
| Animation | react-native-reanimated, react-native-gesture-handler |

## Cấu trúc thư mục

```
src/
├── components/   # Các component giao diện dùng lại (MessageBubble, AppButton, ...)
├── config/       # Khởi tạo Firebase
├── context/      # ThemeContext (sáng/tối)
├── navigation/   # RootNavigator, AuthNavigator, MainNavigator, MainTabNavigator
├── screens/      # auth/ (Login, Register), main/ (Inbox, ChatRoom, People, Search, Settings)
├── services/     # Gọi Firebase/Cloudinary/Expo Push (auth, message, conversation, presence, ...)
└── types/        # Kiểu dữ liệu IUser, IConversation, IMessage
```

## Dữ liệu Firestore

| Collection | Nội dung |
|---|---|
| `users/{uid}` | Tên, avatar, trạng thái online, `lastSeen`, `pushToken` |
| `conversations/{uid1_uid2}` | Người tham gia, tin cuối, số tin chưa đọc, ghim/tắt thông báo/ẩn, đang gõ |
| `messages/{id}` | `conversationId`, người gửi, nội dung, link ảnh, trạng thái, thời gian |

## Chạy dự án

```bash
npm install
npx expo start
```

Quét mã QR bằng Expo Go trên điện thoại, hoặc nhấn `w` để mở trên trình duyệt. Thông báo đẩy chỉ hoạt động trên thiết bị thật.

**Firestore cần một composite index** cho truy vấn tin nhắn:
collection `messages` — `conversationId` (Ascending), `createdAt` (Descending).
Lần đầu mở phòng chat, console sẽ in link tạo index này.

## Nhóm thực hiện

- Nguyễn Hoàng Thái Bình
- Trần Hoài Châu
