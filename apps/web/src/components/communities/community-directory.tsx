/* oxlint-disable react/set-state-in-effect -- Mounting starts an external API request; the response updates directory state. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { api } from "@/lib/api";

type JoinedCommunity = Awaited<
  ReturnType<typeof api.community.getMine>
>["communities"][number];
interface CommunityDirectory {
  communities: JoinedCommunity[];
  error: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
}
const DirectoryContext = createContext<CommunityDirectory | null>(null);

export const CommunityDirectoryProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [communities, setCommunities] = useState<JoinedCommunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    requestId.current += 1;
    const id = requestId.current;
    try {
      const result = await api.community.getMine();
      if (id === requestId.current) {
        setCommunities(result.communities);
        setDirectoryError(null);
      }
    } catch (error) {
      if (id === requestId.current) {
        setDirectoryError(
          error instanceof Error
            ? error.message
            : "Could not load your communities"
        );
      }
    }
    if (id === requestId.current) {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
    return () => {
      requestId.current += 1;
    };
  }, [refresh]);
  const value = useMemo(
    () => ({ communities, error: directoryError, loading, refresh }),
    [communities, directoryError, loading, refresh]
  );
  return (
    <DirectoryContext.Provider value={value}>
      {children}
    </DirectoryContext.Provider>
  );
};

export const useCommunityDirectory = () => {
  const value = useContext(DirectoryContext);
  if (!value) {
    throw new Error(
      "Community directory requires a signed-in dashboard layout"
    );
  }
  return value;
};
