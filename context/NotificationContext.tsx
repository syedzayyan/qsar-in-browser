import { ReactNode, createContext, useState, useEffect } from "react";

// crypto.randomUUID() only exists in secure contexts (HTTPS, or localhost
// specifically) - it's simply undefined over plain HTTP on a LAN IP (e.g.
// testing from a phone against the dev server's network URL), which isn't
// secure. This is just a UI list key, not a security-sensitive ID, so a
// plain random string (same pattern already used for request IDs elsewhere
// in this app) works everywhere without that restriction.
function generateNotificationId(): string {
  return `notif_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export interface AppNotification {
  id: string;
  message: string;
  done?: boolean; // ✅ Marks notification as completed
  type?: 'success' | 'error' | 'warning' | 'info';
  autoClose?: boolean;
  duration?: number; // milliseconds before autoClose
  createdAt?: number;
  updatedAt?: number;
}

interface NotificationContextProps {
  notifications: AppNotification[];
  pushNotification: (n: Omit<AppNotification, "id"> | AppNotification) => void;
  removeNotification: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextProps>({
  notifications: [],
  pushNotification: () => {},
  removeNotification: () => {},
});

export function NotificationContextProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Push or update notification
  const pushNotification = (n: Omit<AppNotification, "id"> | AppNotification) => {
    setNotifications((prev) => {
      const notification = "id" in n && n.id
        ? { ...n, updatedAt: Date.now() }
        : { ...n, id: generateNotificationId(), createdAt: Date.now() };

      const index = prev.findIndex((notif) => notif.id === notification.id);
      if (index !== -1) {
        const updated = [...prev];
        updated[index] = notification;
        return updated;
      }

      return [...prev, notification];
    });
  };

  // Remove notification by ID
  const removeNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  // Watch for notifications marked done and remove them after a timeout
  useEffect(() => {
    const doneNotifications = notifications.filter((n) => n.done);

    doneNotifications.forEach((n) => {
      const timeout = setTimeout(() => {
        setNotifications((prev) => prev.filter((notif) => notif.id !== n.id));
      }, 2000); // ✅ remove after 2 seconds (adjust as needed)

      // Cleanup timeout if notification is removed before timeout
      return () => clearTimeout(timeout);
    });
  }, [notifications]);

  return (
    <NotificationContext.Provider
      value={{ notifications, pushNotification, removeNotification }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export default NotificationContext;
