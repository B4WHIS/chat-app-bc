import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Image,
  TextInput,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "../../components/Avatar";
import ImageViewerModal from "../../components/ImageViewerModal";
import { auth } from "../../config/firebase";
import {
  subscribeConversation,
  togglePinConversation,
  toggleMuteConversation,
  deleteConversation,
  renameGroup,
  leaveGroup,
} from "../../services/conversationService";
import { getConversationImages, normalizeTimestamp } from "../../services/messageService";
import { subscribeUserPresence, formatLastSeen } from "../../services/presenceService";
import { IConversation, IMessage } from "../../types";
import { useTheme } from "../../context/ThemeContext";

interface ChatInfoParams {
  conversationId: string;
  partnerId?: string;
  partnerName?: string;
  partnerAvatar?: string;
}

// Hỏi xác nhận: web không có Alert nhiều nút nên dùng window.confirm
const confirmAction = (title: string, message: string, okText: string, onOk: () => void) => {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: "Hủy", style: "cancel" },
    { text: okText, style: "destructive", onPress: onOk },
  ]);
};

/**
 * Màn hình thông tin cuộc trò chuyện (bấm nút (i) trong phòng chat)
 * - Chat 1-1: avatar, tên, online, ảnh đã gửi, tắt thông báo, ghim, xóa
 * - Nhóm: tên nhóm, thành viên, thêm thành viên, đổi tên, rời nhóm
 */
export const ChatInfoScreen: React.FC<{ navigation: any; route: { params: ChatInfoParams } }> = ({
  navigation,
  route,
}) => {
  const { colors } = useTheme();
  const { conversationId, partnerId, partnerName, partnerAvatar } = route.params;
  const uid = auth.currentUser?.uid || "";

  const [conversation, setConversation] = useState<IConversation | null>(null);
  const [images, setImages] = useState<IMessage[]>([]);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [presence, setPresence] = useState<{ isOnline: boolean; lastSeen?: any }>({ isOnline: false });
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");

  const isGroup = conversation?.isGroup === true;

  useEffect(() => subscribeConversation(conversationId, setConversation), [conversationId]);

  useEffect(() => {
    if (!partnerId || isGroup) return;
    return subscribeUserPresence(partnerId, setPresence);
  }, [partnerId, isGroup]);

  useEffect(() => {
    if (isGroup) return;
    getConversationImages(conversationId)
      .then((list) => {
        // Bỏ ảnh trước thời điểm mình đã xóa cuộc trò chuyện
        const cutOff = normalizeTimestamp(conversation?.deletedAt?.[uid]);
        setImages(list.filter((m) => normalizeTimestamp(m.createdAt) > cutOff));
      })
      .catch((err) => console.warn("Lỗi tải ảnh đã gửi:", err));
  }, [conversationId, isGroup, conversation?.deletedAt, uid]);

  const isPinned = conversation?.pinnedBy?.includes(uid) || false;
  const isMuted = conversation?.mutedBy?.includes(uid) || false;
  const members = conversation?.participantIds || [];
  const title = isGroup ? conversation?.groupName || "Nhóm chat" : partnerName || "Bạn chat";

  const handleDelete = () =>
    confirmAction("Xóa cuộc trò chuyện", `Xóa tin nhắn với "${title}" ở phía bạn?`, "Xóa", async () => {
      await deleteConversation(conversationId, uid);
      navigation.popToTop();
    });

  const handleLeave = () =>
    confirmAction("Rời nhóm", `Bạn sẽ không nhận tin nhắn từ "${title}" nữa.`, "Rời nhóm", async () => {
      await leaveGroup(conversationId, uid);
      navigation.popToTop();
    });

  const handleSaveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    await renameGroup(conversationId, trimmed).catch((err) =>
      Alert.alert("Lỗi đổi tên nhóm", String(err?.message || err))
    );
    setEditingName(false);
  };

  const sectionTitle = (text: string) => (
    <Text style={[styles.sectionTitle, { color: colors.subtext }]}>{text}</Text>
  );

  const actionRow = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, danger = false) => (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={danger ? "#DC2626" : colors.primary} />
      <Text style={[styles.rowText, { color: danger ? "#DC2626" : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  const switchRow = (icon: keyof typeof Ionicons.glyphMap, label: string, value: boolean, onChange: () => void) => (
    <View style={styles.row}>
      <Ionicons name={icon} size={22} color={colors.primary} />
      <Text style={[styles.rowText, { color: colors.text }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.cardBorder }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Quay lại">
          <Ionicons name="chevron-back" size={28} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Thông tin</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Avatar + tên */}
        <View style={styles.profile}>
          <Avatar
            uri={isGroup ? undefined : partnerAvatar}
            name={title}
            size={88}
            isOnline={isGroup ? undefined : presence.isOnline}
          />
          {editingName ? (
            <View style={styles.editRow}>
              <TextInput
                style={[styles.nameInput, { color: colors.text, borderColor: colors.cardBorder }]}
                value={nameInput}
                onChangeText={setNameInput}
                autoFocus
                maxLength={50}
                accessibilityLabel="Tên nhóm mới"
              />
              <TouchableOpacity onPress={handleSaveName} accessibilityLabel="Lưu tên nhóm">
                <Ionicons name="checkmark-circle" size={30} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setEditingName(false)} accessibilityLabel="Hủy đổi tên">
                <Ionicons name="close-circle" size={30} color={colors.subtext} />
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={[styles.name, { color: colors.text }]}>{title}</Text>
          )}
          <Text style={[styles.subtitle, { color: colors.subtext }]}>
            {isGroup
              ? `${members.length} thành viên`
              : presence.isOnline
              ? "Đang hoạt động"
              : formatLastSeen(presence.lastSeen)}
          </Text>
        </View>

        {isGroup ? (
          <>
            {sectionTitle("Tùy chỉnh nhóm")}
            {actionRow("create-outline", "Đổi tên nhóm", () => {
              setNameInput(conversation?.groupName || "");
              setEditingName(true);
            })}
            {actionRow("person-add-outline", "Thêm thành viên", () =>
              navigation.navigate("CreateGroup", {
                addToConversationId: conversationId,
                existingMemberIds: members,
              })
            )}

            {sectionTitle(`Thành viên (${members.length})`)}
            {members.map((id) => {
              const m = conversation?.participantsMap?.[id];
              return (
                <View key={id} style={styles.row}>
                  <Avatar uri={m?.avatarUrl} name={m?.displayName} size={36} />
                  <Text style={[styles.rowText, { color: colors.text }]}>
                    {m?.displayName || "Thành viên"}
                    {id === uid ? " (Bạn)" : ""}
                  </Text>
                </View>
              );
            })}

            {sectionTitle("Quyền riêng tư")}
            {actionRow("exit-outline", "Rời nhóm", handleLeave, true)}
          </>
        ) : (
          <>
            {/* Chat 1-1 chưa có tin nhắn đầu tiên thì chưa có document để ghim/tắt thông báo/xóa */}
            {conversation && (
              <>
                {sectionTitle("Tùy chỉnh")}
                {switchRow("notifications-off-outline", "Tắt thông báo", isMuted, () =>
                  toggleMuteConversation(conversationId, uid, isMuted)
                )}
                {switchRow("pin-outline", "Ghim cuộc trò chuyện", isPinned, () =>
                  togglePinConversation(conversationId, uid, isPinned)
                )}
              </>
            )}

            {sectionTitle(`Ảnh đã gửi (${images.length})`)}
            {images.length === 0 ? (
              <Text style={[styles.emptyText, { color: colors.subtext }]}>Chưa có ảnh nào</Text>
            ) : (
              <View style={styles.grid}>
                {images.map((m) => {
                  const url = m.mediaUrls?.[0];
                  if (!url) return null;
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={styles.gridItem}
                      onPress={() => setSelectedImage(url)}
                      accessibilityLabel="Xem ảnh"
                    >
                      <Image source={{ uri: url }} style={styles.gridImage} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {conversation && (
              <>
                {sectionTitle("Quyền riêng tư")}
                {actionRow("trash-outline", "Xóa cuộc trò chuyện", handleDelete, true)}
              </>
            )}
          </>
        )}
      </ScrollView>

      <ImageViewerModal
        visible={Boolean(selectedImage)}
        imageUrl={selectedImage}
        onClose={() => setSelectedImage(null)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 18, fontWeight: "700", marginLeft: 8 },
  content: { paddingBottom: 32 },
  profile: { alignItems: "center", paddingVertical: 24, paddingHorizontal: 16 },
  name: { fontSize: 22, fontWeight: "700", marginTop: 12, textAlign: "center" },
  subtitle: { fontSize: 14, marginTop: 4 },
  editRow: { flexDirection: "row", alignItems: "center", marginTop: 12, gap: 6 },
  nameInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    minWidth: 180,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 14,
  },
  rowText: { flex: 1, fontSize: 16 },
  emptyText: { paddingHorizontal: 16, fontSize: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 14 },
  gridItem: { width: "33.33%", aspectRatio: 1, padding: 2 },
  gridImage: { flex: 1, borderRadius: 6, backgroundColor: "#E5E7EB" },
});

export default ChatInfoScreen;
