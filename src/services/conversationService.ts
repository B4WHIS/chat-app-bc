import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  onSnapshot,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
  deleteField,
} from "firebase/firestore";
import { db, auth } from "../config/firebase";
import { IConversation, IUser } from "../types";
import { clearCachedMessages } from "./cacheService";

/**
 * Tạo ID cuộc hội thoại chuẩn hóa [uid1, uid2].sort().join('_') để chống trùng lặp
 */
export const generateConversationId = (uid1: string, uid2: string): string => {
  return [uid1, uid2].sort().join("_");
};

/**
 * Lấy hoặc chuẩn bị cuộc trò chuyện (Hỗ trợ Lazy Creation)
 * - Nếu đã tồn tại trên Firestore: Trả về cuộc hội thoại
 * - Nếu chưa có: Tạo đối tượng mẫu trong bộ nhớ, sẵn sàng ghi Firestore khi gửi tin nhắn đầu tiên
 */
export const getOrCreateConversation = async (
  myUser: { id: string; displayName?: string; avatarUrl?: string },
  partnerUser: { id: string; displayName?: string; avatarUrl?: string }
): Promise<{ conversation: IConversation; isNew: boolean }> => {
  const conversationId = generateConversationId(myUser.id, partnerUser.id);
  const convRef = doc(db, "conversations", conversationId);
  const convSnap = await getDoc(convRef);

  if (convSnap.exists()) {
    return {
      conversation: { id: convSnap.id, ...(convSnap.data() as any) },
      isNew: false,
    };
  }

  // Khởi tạo đối tượng tạm thời (Lazy Create)
  const draftConversation: IConversation = {
    id: conversationId,
    participantIds: [myUser.id, partnerUser.id],
    participantsMap: {
      [myUser.id]: {
        displayName: myUser.displayName || "Bạn",
        avatarUrl: myUser.avatarUrl || "",
      },
      [partnerUser.id]: {
        displayName: partnerUser.displayName || "Bạn bè",
        avatarUrl: partnerUser.avatarUrl || "",
      },
    },
    lastMessageText: "",
    lastMessageSenderId: "",
    lastMessageTimestamp: null,
    unreadCount: {
      [myUser.id]: 0,
      [partnerUser.id]: 0,
    },
    pinnedBy: [],
    mutedBy: [],
    hiddenBy: [],
    updatedAt: new Date().toISOString(),
  };

  return {
    conversation: draftConversation,
    isNew: true,
  };
};

/**
 * Tạo cuộc hội thoại chính thức trên Firestore khi gửi tin nhắn đầu tiên
 */
export const createConversationOnFirstMessage = async (
  myUser: { id: string; displayName?: string; avatarUrl?: string },
  partnerUser: { id: string; displayName?: string; avatarUrl?: string },
  firstMessageText: string
): Promise<IConversation> => {
  const conversationId = generateConversationId(myUser.id, partnerUser.id);
  const convRef = doc(db, "conversations", conversationId);

  const newConversation: IConversation = {
    id: conversationId,
    participantIds: [myUser.id, partnerUser.id],
    participantsMap: {
      [myUser.id]: {
        displayName: myUser.displayName || "Bạn",
        avatarUrl: myUser.avatarUrl || "",
      },
      [partnerUser.id]: {
        displayName: partnerUser.displayName || "Bạn bè",
        avatarUrl: partnerUser.avatarUrl || "",
      },
    },
    lastMessageText: firstMessageText,
    lastMessageSenderId: myUser.id,
    lastMessageTimestamp: serverTimestamp(),
    unreadCount: {
      [myUser.id]: 0,
      [partnerUser.id]: 1,
    },
    pinnedBy: [],
    mutedBy: [],
    hiddenBy: [],
    updatedAt: serverTimestamp(),
  };

  await setDoc(convRef, newConversation, { merge: true });
  return newConversation;
};

/**
 * Lắng nghe 1 cuộc trò chuyện theo thời gian thực (đổi tên nhóm, thêm/rời thành viên, ghim, tắt thông báo).
 * Trả về null nếu chưa tồn tại (chat 1-1 chưa gửi tin đầu tiên).
 */
export const subscribeConversation = (
  conversationId: string,
  onUpdate: (conversation: IConversation | null) => void
): (() => void) =>
  onSnapshot(
    doc(db, "conversations", conversationId),
    (snap) => onUpdate(snap.exists() ? ({ id: snap.id, ...(snap.data() as any) } as IConversation) : null),
    (err) => console.warn("Lỗi lắng nghe conversation:", err)
  );

/**
 * Đổi tên nhóm (mọi thành viên đều được đổi)
 */
export const renameGroup = async (conversationId: string, groupName: string): Promise<void> => {
  await updateDoc(doc(db, "conversations", conversationId), { groupName: groupName.trim() });
};

/**
 * Thêm thành viên vào nhóm
 */
export const addGroupMembers = async (
  conversationId: string,
  members: { id: string; displayName?: string; avatarUrl?: string }[]
): Promise<void> => {
  const updates: Record<string, unknown> = {
    participantIds: arrayUnion(...members.map((m) => m.id)),
  };
  members.forEach((m) => {
    updates[`participantsMap.${m.id}`] = { displayName: m.displayName || "Bạn bè", avatarUrl: m.avatarUrl || "" };
    updates[`unreadCount.${m.id}`] = 0;
  });
  await updateDoc(doc(db, "conversations", conversationId), updates);
};

/**
 * Rời nhóm: bỏ mình khỏi participantIds nên nhóm không còn hiện trong danh sách chat của mình
 */
export const leaveGroup = async (conversationId: string, userId: string): Promise<void> => {
  await updateDoc(doc(db, "conversations", conversationId), {
    participantIds: arrayRemove(userId),
    [`participantsMap.${userId}`]: deleteField(),
    [`unreadCount.${userId}`]: deleteField(),
  });
  await clearCachedMessages(conversationId);
};

/**
 * Tạo nhóm chat: ID tự sinh (không ghép uid như chat 1-1), mọi thành viên nằm trong participantIds
 */
export const createGroupConversation = async (
  groupName: string,
  members: { id: string; displayName?: string; avatarUrl?: string }[]
): Promise<IConversation> => {
  const convRef = doc(collection(db, "conversations"));
  const creatorId = members[0].id;
  const participantsMap: IConversation["participantsMap"] = {};
  const unreadCount: Record<string, number> = {};
  members.forEach((m) => {
    participantsMap[m.id] = { displayName: m.displayName || "Bạn bè", avatarUrl: m.avatarUrl || "" };
    unreadCount[m.id] = 0;
  });

  const group: IConversation = {
    id: convRef.id,
    isGroup: true,
    groupName: groupName.trim(),
    participantIds: members.map((m) => m.id),
    participantsMap,
    lastMessageText: "Đã tạo nhóm",
    lastMessageSenderId: creatorId,
    lastMessageTimestamp: serverTimestamp(),
    unreadCount,
    pinnedBy: [],
    mutedBy: [],
    hiddenBy: [],
    updatedAt: serverTimestamp(),
  };
  await setDoc(convRef, group);
  return group;
};

/**
 * Lắng nghe danh sách cuộc trò chuyện thời gian thực (Real-time) qua onSnapshot
 * Sắp xếp tin nhắn mới nhất lên đầu (in-memory sort để không bị lỗi thiếu Firestore Index)
 */
export const subscribeConversations = (
  userId: string,
  onUpdate: (conversations: IConversation[]) => void,
  onError?: (error: Error) => void
): (() => void) => {
  try {
    const conversationsRef = collection(db, "conversations");
    const q = query(
      conversationsRef,
      where("participantIds", "array-contains", userId)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const getTimestampMillis = (val: any): number => {
          if (!val) return 0;
          if (typeof val === "number") return val;
          if (val instanceof Date) return val.getTime();
          if (typeof val === "string") return new Date(val).getTime() || 0;
          if (typeof val === "object" && typeof val.toMillis === "function") {
            return val.toMillis();
          }
          if (typeof val === "object" && typeof val.toDate === "function") {
            return val.toDate().getTime();
          }
          return 0;
        };

        const list: IConversation[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as any;
          // Lọc bỏ nếu đã ẩn
          if (data.hiddenBy && Array.isArray(data.hiddenBy) && data.hiddenBy.includes(userId)) {
            return;
          }
          // Lọc bỏ nếu đã xóa (deletedAt) và chưa có tin nhắn mới sau thời điểm xóa
          if (data.deletedAt && data.deletedAt[userId]) {
            const deletedTime = getTimestampMillis(data.deletedAt[userId]);
            const lastMsgTime = getTimestampMillis(data.lastMessageTimestamp || data.updatedAt);
            if (lastMsgTime <= deletedTime) {
              return;
            }
          }
          list.push({ id: docSnap.id, ...data });
        });

        // Sắp xếp theo updatedAt mới nhất lên đầu
        list.sort((a, b) => {
          const timeA = getTimestampMillis(a.updatedAt);
          const timeB = getTimestampMillis(b.updatedAt);
          return timeB - timeA;
        });

        onUpdate(list);
      },
      (error) => {
        console.warn("Lỗi lắng nghe conversations:", error);
        if (onError) onError(error);
      }
    );

    return unsubscribe;
  } catch (err: any) {
    console.warn("Exception subscribeConversations:", err);
    if (onError) onError(err);
    return () => {};
  }
};

/**
 * Ghim hoặc Bỏ ghim cuộc trò chuyện (Đồng bộ Cloud Firestore)
 */
export const togglePinConversation = async (
  conversationId: string,
  userId: string,
  isCurrentlyPinned: boolean
): Promise<void> => {
  const convRef = doc(db, "conversations", conversationId);
  await updateDoc(convRef, {
    pinnedBy: isCurrentlyPinned ? arrayRemove(userId) : arrayUnion(userId),
  });
};

/**
 * Tắt hoặc Bật chuông thông báo (Đồng bộ Cloud Firestore)
 */
export const toggleMuteConversation = async (
  conversationId: string,
  userId: string,
  isCurrentlyMuted: boolean
): Promise<void> => {
  const convRef = doc(db, "conversations", conversationId);
  await updateDoc(convRef, {
    mutedBy: isCurrentlyMuted ? arrayRemove(userId) : arrayUnion(userId),
  });
};

/**
 * Đánh dấu đã đọc tin nhắn
 */
export const markConversationAsRead = async (
  conversationId: string,
  userId: string
): Promise<void> => {
  try {
    const convRef = doc(db, "conversations", conversationId);
    await updateDoc(convRef, {
      [`unreadCount.${userId}`]: 0,
    });
  } catch (error) {
    console.warn("Lỗi đánh dấu đã đọc:", error);
  }
};

/**
 * Xóa 1 chiều (Soft Delete): Ẩn cuộc trò chuyện phía người dùng (thêm userId vào hiddenBy)
 */
export const deleteConversation = async (
  conversationId: string,
  userId?: string
): Promise<void> => {
  const activeUserId = (userId && userId !== "current_user") ? userId : auth.currentUser?.uid;
  if (!activeUserId) return;
  const convRef = doc(db, "conversations", conversationId);
  await setDoc(
    convRef,
    {
      hiddenBy: arrayUnion(activeUserId),
      [`deletedAt.${activeUserId}`]: serverTimestamp(),
    },
    { merge: true }
  );
  await clearCachedMessages(conversationId);
};

/**
 * Tự động tìm các tin nhắn của user trên Firestore và khôi phục
 * document tương ứng trong collection 'conversations' nếu bị thiếu
 */
export const repairMissingConversations = async (userId: string): Promise<void> => {
  if (!userId) return;

  try {
    let deletedConvIds: string[] = [];
    try {
      const userSnap = await getDoc(doc(db, "users", userId));
      if (userSnap.exists()) {
        deletedConvIds = userSnap.data()?.deletedConversationIds || [];
      }
    } catch {
      // Bỏ qua nếu không đọc được user document
    }

    const messagesRef = collection(db, "messages");
    const q = query(messagesRef, where("senderId", "==", userId));
    const snap = await getDocs(q);

    if (snap.empty) return;

    const convIds = Array.from(
      new Set(snap.docs.map((d) => d.data().conversationId).filter(Boolean))
    );

    for (const convId of convIds) {
      if (convId === "conv-1") continue;
      // Bỏ qua nếu cuộc trò chuyện này đã được người dùng chủ động xóa
      if (deletedConvIds.includes(convId)) continue;

      const convRef = doc(db, "conversations", convId);
      const convSnap = await getDoc(convRef);

      if (convSnap.exists()) {
        const cData = convSnap.data();
        if (cData.participantIds && !Array.isArray(cData.participantIds)) {
          const arr = Object.values(cData.participantIds).filter(Boolean);
          await updateDoc(convRef, {
            participantIds: arr,
            pinnedBy: Array.isArray(cData.pinnedBy) ? cData.pinnedBy : [],
            mutedBy: Array.isArray(cData.mutedBy) ? cData.mutedBy : [],
          });
        }
      } else {
        const allMsgQuery = query(messagesRef, where("conversationId", "==", convId));
        const allMsgSnap = await getDocs(allMsgQuery);
        let lastText = "";
        let lastSender = userId;
        let lastTimestamp: unknown = serverTimestamp();
        let partnerId = "";

        if (!allMsgSnap.empty) {
          const msgs: { text?: string; mediaUrls?: string[]; senderId?: string; createdAt?: unknown }[] = [];
          allMsgSnap.forEach((d) => {
            const mData = d.data();
            msgs.push(mData);
            if (mData.senderId && mData.senderId !== userId && !partnerId) {
              partnerId = mData.senderId;
            }
          });

          const getMs = (val: unknown): number => {
            if (!val) return 0;
            if (typeof val === "number") return val;
            if (val instanceof Date) return val.getTime();
            if (typeof val === "string") return new Date(val).getTime() || 0;
            if (typeof val === "object" && val !== null && "toMillis" in val) {
              return (val as { toMillis: () => number }).toMillis();
            }
            if (typeof val === "object" && val !== null && "seconds" in val) {
              return (val as { seconds: number }).seconds * 1000;
            }
            return 0;
          };
          msgs.sort((a, b) => getMs(b.createdAt) - getMs(a.createdAt));
          lastText = msgs[0].text || (msgs[0].mediaUrls?.length ? "[Hình ảnh]" : "");
          lastSender = msgs[0].senderId || userId;
          if (msgs[0].createdAt) {
            lastTimestamp = msgs[0].createdAt;
          }
        }

        // Nếu tất cả tin nhắn đều do user gửi, tìm partnerId từ convId không dùng split('_')
        if (!partnerId) {
          if (convId.startsWith(userId + "_")) {
            partnerId = convId.slice(userId.length + 1);
          } else if (convId.endsWith("_" + userId)) {
            partnerId = convId.slice(0, -(userId.length + 1));
          }
        }

        // Không khôi phục nếu không xác định được partnerId hợp lệ
        if (!partnerId) continue;

        let partnerName = "Bạn bè";
        let partnerAvatar = "";
        const uSnap = await getDoc(doc(db, "users", partnerId));
        if (uSnap.exists()) {
          const uData = uSnap.data();
          partnerName = uData.displayName || uData.email?.split("@")[0] || "Bạn bè";
          partnerAvatar = uData.avatarUrl || "";
        }

        const newConv = {
          id: convId,
          participantIds: [userId, partnerId],
          participantsMap: {
            [userId]: { displayName: "Bạn", avatarUrl: "" },
            [partnerId]: { displayName: partnerName, avatarUrl: partnerAvatar },
          },
          lastMessageText: lastText,
          lastMessageSenderId: lastSender,
          lastMessageTimestamp: lastTimestamp,
          unreadCount: { [userId]: 0, [partnerId]: 0 },
          pinnedBy: [],
          mutedBy: [],
          updatedAt: lastTimestamp,
        };

        await setDoc(convRef, newConv, { merge: true });
        console.log("Khôi phục thành công conversation record:", convId);
      }
    }
  } catch (err) {
    console.warn("Lỗi repairMissingConversations:", err);
  }
};


/**
 * Cập nhật trạng thái soạn tin (isTyping) của người dùng vào mảng typingUsers (TASK-C3.2)
 */
export const setTypingStatus = async (
  conversationId: string,
  userId: string,
  isTyping: boolean
): Promise<void> => {
  if (!conversationId || !userId) return;

  try {
    const convRef = doc(db, "conversations", conversationId);
    await updateDoc(convRef, {
      typingUsers: isTyping ? arrayUnion(userId) : arrayRemove(userId),
    });
  } catch (err) {
    console.warn("Lỗi cập nhật typing status:", err);
  }
};

/**
 * Lắng nghe mảng typingUsers trong cuộc trò chuyện theo thời gian thực (TASK-C3.2)
 */
export const subscribeTypingUsers = (
  conversationId: string,
  onUpdate: (typingUsers: string[]) => void
): (() => void) => {
  if (!conversationId) {
    onUpdate([]);
    return () => {};
  }

  const convRef = doc(db, "conversations", conversationId);
  const unsubscribe = onSnapshot(
    convRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const typingUsers: string[] = Array.isArray(data?.typingUsers)
          ? data.typingUsers
          : [];
        onUpdate(typingUsers);
      } else {
        onUpdate([]);
      }
    },
    (err) => {
      console.warn("Lỗi lắng nghe typing status:", err);
    }
  );

  return unsubscribe;
};
