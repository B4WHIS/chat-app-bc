import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "../../components/Avatar";
import AppButton from "../../components/AppButton";
import { auth } from "../../config/firebase";
import { searchUsers, getUserProfile } from "../../services/userService";
import { subscribeChatContacts } from "../../services/messageService";
import { createGroupConversation, addGroupMembers } from "../../services/conversationService";
import { IUser } from "../../types";
import { useTheme } from "../../context/ThemeContext";

/**
 * Tạo nhóm chat: đặt tên nhóm + chọn ít nhất 2 thành viên.
 * Có addToConversationId thì thành màn hình "Thêm thành viên" cho nhóm đã có.
 */
export const CreateGroupScreen: React.FC<{
  navigation: any;
  route?: { params?: { addToConversationId?: string; existingMemberIds?: string[] } };
}> = ({ navigation, route }) => {
  const { colors } = useTheme();
  const addToConversationId = route?.params?.addToConversationId;
  const existingMemberIds = route?.params?.existingMemberIds || [];
  const isAddMode = Boolean(addToConversationId);
  const [groupName, setGroupName] = useState("");
  const [keyword, setKeyword] = useState("");
  const [contacts, setContacts] = useState<IUser[]>([]);
  const [searchResults, setSearchResults] = useState<IUser[]>([]);
  // Lưu cả object người được chọn để vẫn giữ khi chuyển qua lại giữa danh bạ và kết quả tìm kiếm
  const [selected, setSelected] = useState<Record<string, IUser>>({});
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const selectedIds = Object.keys(selected);

  // Mặc định: danh bạ = những người đã nhắn tin 1-1
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    return subscribeChatContacts(uid, (list) => {
      setContacts(list);
      setLoading(false);
    });
  }, []);

  // Gõ từ khóa: tìm trên toàn bộ user (debounce 300ms)
  useEffect(() => {
    if (!keyword.trim()) {
      setSearchResults([]);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      setSearchResults(await searchUsers(keyword));
      setLoading(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [keyword]);

  const isSearching = keyword.trim().length > 0;
  const visibleUsers = useMemo(
    () => (isSearching ? searchResults : contacts).filter((u) => !existingMemberIds.includes(u.id)),
    [isSearching, searchResults, contacts, existingMemberIds]
  );

  const toggleUser = (user: IUser) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[user.id]) delete next[user.id];
      else next[user.id] = user;
      return next;
    });
  };

  const selectedMembers = Object.values(selected).map((u) => ({
    id: u.id,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
  }));

  const canCreate = isAddMode
    ? selectedIds.length >= 1
    : groupName.trim().length > 0 && selectedIds.length >= 2;

  const handleCreate = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || !canCreate) return;

    setCreating(true);
    try {
      if (addToConversationId) {
        await addGroupMembers(addToConversationId, selectedMembers);
        navigation.goBack();
        return;
      }
      const me = await getUserProfile(uid);
      const members = [
        {
          id: uid,
          displayName: me?.displayName || auth.currentUser?.email?.split("@")[0] || "Bạn",
          avatarUrl: me?.avatarUrl || "",
        },
        ...selectedMembers,
      ];
      const group = await createGroupConversation(groupName, members);
      navigation.replace("ChatRoom", { conversationId: group.id, conversation: group });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      Alert.alert("Lỗi tạo nhóm", msg);
      setCreating(false);
    }
  };

  const renderUser = ({ item }: { item: IUser }) => {
    const isSelected = Boolean(selected[item.id]);
    return (
      <TouchableOpacity
        style={[styles.userRow, { borderBottomColor: colors.cardBorder }]}
        onPress={() => toggleUser(item)}
        activeOpacity={0.7}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isSelected }}
        accessibilityLabel={item.displayName || item.email}
      >
        <Avatar uri={item.avatarUrl} name={item.displayName} size={44} />
        <View style={styles.userInfo}>
          <Text style={[styles.userName, { color: colors.text }]} numberOfLines={1}>
            {item.displayName || item.email?.split("@")[0]}
          </Text>
          <Text style={[styles.userEmail, { color: colors.subtext }]} numberOfLines={1}>
            {item.email}
          </Text>
        </View>
        <Ionicons
          name={isSelected ? "checkmark-circle" : "ellipse-outline"}
          size={26}
          color={isSelected ? colors.primary : colors.subtext}
        />
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.cardBorder }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Quay lại">
          <Ionicons name="chevron-back" size={28} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>
          {isAddMode ? "Thêm thành viên" : "Tạo nhóm mới"}
        </Text>
      </View>

      <View style={styles.form}>
        {!isAddMode && (
          <TextInput
            style={[styles.input, { color: colors.text, backgroundColor: colors.card, borderColor: colors.cardBorder }]}
            placeholder="Tên nhóm"
            placeholderTextColor={colors.subtext}
            value={groupName}
            onChangeText={setGroupName}
            maxLength={50}
          />
        )}
        <TextInput
          style={[styles.input, { color: colors.text, backgroundColor: colors.card, borderColor: colors.cardBorder }]}
          placeholder="Tìm tất cả người dùng theo tên hoặc email"
          placeholderTextColor={colors.subtext}
          value={keyword}
          onChangeText={setKeyword}
        />
        <Text style={[styles.hint, { color: colors.subtext }]}>
          Đã chọn {selectedIds.length} thành viên{isAddMode ? "" : " (cần ít nhất 2)"}
          {selectedIds.length > 0
            ? `: ${Object.values(selected).map((u) => u.displayName || u.email).join(", ")}`
            : ""}
        </Text>
        <Text style={[styles.sectionLabel, { color: colors.primary }]}>
          {isSearching ? "Kết quả tìm kiếm" : "Danh bạ (người đã nhắn tin)"}
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.loading} color={colors.primary} />
      ) : (
        <FlatList
          data={visibleUsers}
          keyExtractor={(item) => item.id}
          renderItem={renderUser}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={[styles.emptyText, { color: colors.subtext }]}>
              {isSearching
                ? "Không tìm thấy người dùng phù hợp."
                : "Danh bạ trống. Gõ tên hoặc email để tìm người dùng."}
            </Text>
          }
        />
      )}

      <View style={styles.footer}>
        <AppButton
          title={isAddMode ? "Thêm vào nhóm" : "Tạo nhóm"}
          onPress={handleCreate}
          loading={creating}
          disabled={!canCreate || creating}
        />
      </View>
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
  title: { fontSize: 18, fontWeight: "700", marginLeft: 8 },
  form: { padding: 16, gap: 10 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  hint: { fontSize: 13 },
  sectionLabel: { fontSize: 13, fontWeight: "700", textTransform: "uppercase" },
  emptyText: { textAlign: "center", padding: 24, fontSize: 14 },
  loading: { marginTop: 24 },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  userInfo: { flex: 1, marginLeft: 12 },
  userName: { fontSize: 15, fontWeight: "600" },
  userEmail: { fontSize: 13, marginTop: 2 },
  footer: { padding: 16 },
});

export default CreateGroupScreen;
