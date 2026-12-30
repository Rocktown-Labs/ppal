import type { TicketContract } from "@ppal/contracts/tickets";
import { ticketLegOperators } from "@ppal/contracts/tickets";
import { supportedUploadMimeTypes } from "@ppal/contracts/uploads";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useRef, useState } from "react";
import { ActivityIndicator, Modal, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { HapticPressable } from "@/components/ui/haptic-pressable";
import { isDemoUser, useAppState } from "@/lib/app-state";
import {
  confirmTicket,
  getTicket,
  getUpload,
  retryTicketResolution,
  reviewTicket,
  searchCatalog,
  toReviewLeg,
  uploadTicket,
} from "@/lib/ticket-api";
import type { ReviewLeg } from "@/lib/ticket-api";

const inputClass = "rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white";

function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <HapticPressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={`my-2 rounded-xl p-3 ${disabled ? "bg-zinc-800" : "bg-emerald-500"}`}
    >
      <Text className={`text-center font-bold ${disabled ? "text-zinc-500" : "text-zinc-950"}`}>
        {label}
      </Text>
    </HapticPressable>
  );
}

function Failure({ error }: { error: Error | null }) {
  return error ? (
    <Text accessibilityRole="alert" className="my-2 text-sm text-rose-400">
      {error.message}
    </Text>
  ) : null;
}

function LegEditor({
  leg,
  index,
  update,
}: {
  leg: ReviewLeg;
  index: number;
  update: (patch: Partial<ReviewLeg>) => void;
}) {
  const [search, setSearch] = useState(""),
    [target, setTarget] = useState(leg.targetValue?.toString() ?? ""),
    catalog = useQuery({
      enabled: search.trim().length >= 2,
      queryFn: () => searchCatalog(search),
      queryKey: ["ticket-catalog", search],
    });
  return (
    <View className="my-2 gap-2 rounded-2xl border border-zinc-800 p-3">
      <Text className="font-bold text-white">
        Leg {index + 1} · {leg.subjectName}
      </Text>
      <Text className="text-xs text-zinc-400">
        {leg.sportsEventId && leg.marketId && (leg.subjectType === "game" || leg.participantId)
          ? "Catalog matched — review before confirming"
          : "Needs a catalog match before tracking"}
      </Text>
      <Text className="text-xs text-zinc-400">Description</Text>
      <TextInput
        accessibilityLabel={`Leg ${index + 1} description`}
        className={inputClass}
        value={leg.displayDescription}
        onChangeText={(displayDescription) => update({ displayDescription })}
      />
      <Text className="text-xs text-zinc-400">Target value (blank for moneyline)</Text>
      <TextInput
        accessibilityLabel={`Leg ${index + 1} target`}
        keyboardType="numbers-and-punctuation"
        className={inputClass}
        value={target}
        onChangeText={(value) => {
          setTarget(value);
          update({ targetValue: value.trim() === "" ? null : Number(value) });
        }}
      />
      <Text className="text-xs text-zinc-400">Operator</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {ticketLegOperators.map((operator) => (
          <HapticPressable
            key={operator}
            accessibilityRole="button"
            accessibilityState={{ selected: operator === leg.operator }}
            onPress={() => update({ operator })}
            className={`mr-2 rounded-lg p-2 ${operator === leg.operator ? "bg-emerald-800" : "bg-zinc-800"}`}
          >
            <Text className="text-white">{operator}</Text>
          </HapticPressable>
        ))}
      </ScrollView>
      <Text className="text-xs text-zinc-400">
        Search to correct the player/team, market, or matchup
      </Text>
      <TextInput
        accessibilityLabel={`Leg ${index + 1} catalog search`}
        autoCapitalize="none"
        className={inputClass}
        placeholder="Player, team, market or league"
        placeholderTextColor="#71717a"
        value={search}
        onChangeText={setSearch}
      />
      {catalog.isLoading && <ActivityIndicator color="#34d399" />}
      <Failure error={catalog.error} />
      {catalog.data && (
        <View>
          {catalog.data.participants
            .filter((p) => p.type === leg.subjectType)
            .map((p) => (
              <Action
                key={p.id}
                label={`${p.id === leg.participantId ? "✓ " : ""}${p.name} · ${p.leagueName ?? p.sportName}`}
                onPress={() =>
                  update({
                    leagueId: p.leagueId,
                    participantId: p.id,
                    sportId: p.sportId,
                    sportsEventId: null,
                    subjectName: p.name,
                  })
                }
              />
            ))}
          {catalog.data.markets
            .filter((m) => m.subjectType === leg.subjectType)
            .map((m) => (
              <Action
                key={m.id}
                label={`${m.id === leg.marketId ? "✓ " : ""}${m.name}`}
                onPress={() => update({ marketId: m.id })}
              />
            ))}
          {catalog.data.events.map((e) => (
            <Action
              key={e.id}
              label={`${e.id === leg.sportsEventId ? "✓ " : ""}${e.homeName ?? "Home"} vs ${e.awayName ?? "Away"} · ${new Date(e.startsAt).toLocaleString()}`}
              onPress={() => update({ sportsEventId: e.id })}
            />
          ))}
          {catalog.data.participants.length +
            catalog.data.markets.length +
            catalog.data.events.length ===
            0 && (
            <Text className="text-zinc-400">
              No catalog results. Retry provider matching when lineups are available.
            </Text>
          )}
        </View>
      )}
      <Text className="text-xs text-zinc-500">
        Event: {leg.sportsEventId ?? "Not matched"} · Market: {leg.marketId ?? "Not matched"}
      </Text>
    </View>
  );
}

function TicketEditor({
  ticket,
  onComplete,
  onReload,
}: {
  ticket: TicketContract;
  onComplete: () => Promise<void>;
  onReload: (ticket: TicketContract) => void;
}) {
  const [legs, setLegs] = useState(() => ticket.legs.map(toReviewLeg));
  const [isEditing, setIsEditing] = useState(false);
  const save = useMutation({
    mutationKey: ["ticket-intake"],
    mutationFn: async (confirm: boolean) => {
      // A lost confirmation response must not make a retry submit a second review.
      const current = await getTicket(ticket.id);
      if (!["needs_review", "draft"].includes(current.status)) {
        await onComplete();
        return;
      }
      await reviewTicket(ticket.id, legs);
      if (confirm) {
        await confirmTicket(ticket.id);
        await onComplete();
      }
    },
  });
  const retry = useMutation({
    mutationKey: ["ticket-intake"],
    mutationFn: () => retryTicketResolution(ticket.id),
    onSuccess: onReload,
  });
  const valid = legs.every(
    (leg) =>
      leg.displayDescription.trim().length > 0 &&
      (leg.targetValue === null || Number.isFinite(leg.targetValue)),
  );
  const complete =
    valid &&
    legs.every(
      (leg) =>
        leg.marketId &&
        leg.sportsEventId &&
        (leg.subjectType === "game" || leg.participantId) &&
        (leg.targetValue === null || Number.isFinite(leg.targetValue)),
    );
  const pending = save.isPending || retry.isPending;
  return (
    <View>
      <Text className="text-lg font-bold text-white">Review {legs.length} extracted legs</Text>
      <Text className="my-2 text-sm text-zinc-400">
        Check each selection and target. Tracking begins only after every leg matches a supported
        provider event.
      </Text>
      <Action
        label="Retry provider matching"
        disabled={pending || isEditing}
        onPress={() => retry.mutate()}
      />
      {isEditing && (
        <Text className="text-xs text-zinc-400">
          Save your edits before retrying provider matching.
        </Text>
      )}
      <Failure error={retry.error} />
      {legs.map((leg, index) => (
        <LegEditor
          key={leg.id}
          leg={leg}
          index={index}
          update={(patch) => {
            if (pending) {
              return;
            }
            setIsEditing(true);
            setLegs((previous) =>
              previous.map((item) => (item.id === leg.id ? { ...item, ...patch } : item)),
            );
          }}
        />
      ))}
      <Failure error={save.error} />
      {pending && <ActivityIndicator color="#34d399" />}
      <Action
        label={save.isPending ? "Saving…" : "Save review"}
        disabled={pending || !valid}
        onPress={() => save.mutate(false, { onSuccess: () => setIsEditing(false) })}
      />
      <Action
        label="Confirm & start tracking"
        disabled={pending || !complete}
        onPress={() => save.mutate(true)}
      />
      {!complete && (
        <Text className="text-sm text-amber-400">
          Some legs need a catalog match. Save the review and retry when provider lineups are
          published.
        </Text>
      )}
    </View>
  );
}

function TicketReview({
  ticketId,
  onComplete,
}: {
  ticketId: string;
  onComplete: () => Promise<void>;
}) {
  const queryClient = useQueryClient(),
    ticket = useQuery({
      queryFn: () => getTicket(ticketId),
      queryKey: ["intake-ticket", ticketId],
    });
  if (ticket.data) {
    if (!["needs_review", "draft"].includes(ticket.data.status)) {
      return (
        <View>
          <Text className="text-white">This ticket is already {ticket.data.status}.</Text>
          <Action
            label="Back to tickets"
            onPress={() => {
              void onComplete();
            }}
          />
        </View>
      );
    }
    return (
      <TicketEditor
        key={`${ticket.data.id}:${ticket.data.updatedAt}:${ticket.data.legs.map((leg) => leg.resolverStatus).join(",")}`}
        ticket={ticket.data}
        onComplete={onComplete}
        onReload={(updated) => {
          queryClient.setQueryData(["intake-ticket", ticketId], updated);
        }}
      />
    );
  }
  return (
    <View>
      <ActivityIndicator color="#34d399" />
      <Failure error={ticket.error} />
      {ticket.error && (
        <Action
          label="Retry loading ticket"
          onPress={() => {
            void ticket.refetch();
          }}
        />
      )}
    </View>
  );
}

export function TicketIntake({
  visible,
  onClose,
  ticketId,
}: {
  visible: boolean;
  onClose: () => void;
  ticketId?: string;
}) {
  const { user } = useAppState(),
    queryClient = useQueryClient(),
    [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null),
    [mode, setMode] = useState<"live" | "historical">("live"),
    [selectionError, setSelectionError] = useState<Error | null>(null),
    started = useRef(0),
    upload = useMutation({
      mutationKey: ["ticket-intake"],
      mutationFn: async () => {
        if (!file) {
          throw new Error("Select a slip first.");
        }
        return await uploadTicket(file, mode);
      },
      onSuccess: () => {
        started.current = Date.now();
      },
    }),
    status = useQuery({
      enabled: visible && Boolean(upload.data?.id),
      queryFn: async () => {
        if (!upload.data) throw new Error("Select a slip first.");
        const result = await getUpload(upload.data.id);
        if (result.status === "failed")
          throw new Error(result.error ?? "Ticket extraction failed.");
        if (!result.ticketId && Date.now() - started.current > 120_000) {
          throw new Error(
            "Extraction is taking longer than expected. Retry checking its status; your upload is saved.",
          );
        }
        return result;
      },
      queryKey: ["intake-upload", upload.data?.id],
      refetchInterval: (query) => (query.state.data?.ticketId || query.state.error ? false : 2000),
      retry: false,
    }),
    resolvedId = ticketId ?? status.data?.ticketId ?? upload.data?.ticketId,
    complete = async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-dashboard-data"] });
      onClose();
    },
    selectFile = async () => {
      try {
        const result = await DocumentPicker.getDocumentAsync({
          copyToCacheDirectory: true,
          type: [...supportedUploadMimeTypes],
        });
        if (result.canceled) {
          return;
        }
        const [asset] = result.assets;
        if (!asset) {
          return;
        }
        setFile(asset);
        setSelectionError(null);
        upload.reset();
      } catch (error) {
        setSelectionError(error instanceof Error ? error : new Error("Could not select the file."));
      }
    },
    busy = useIsMutating({ mutationKey: ["ticket-intake"] }) > 0;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <SafeAreaView className="flex-1 bg-zinc-950" style={{ backgroundColor: "#09090b", flex: 1 }}>
        <View className="flex-row items-center justify-between border-b border-zinc-800 p-4">
          <Text className="text-lg font-bold text-white">
            {resolvedId ? "Review ticket" : "Upload bet slip"}
          </Text>
          <Action label="Close" disabled={busy} onPress={onClose} />
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
        >
          {!user || isDemoUser(user) ? (
            <Text className="text-white">
              Sign in with a real account to upload and track tickets.
            </Text>
          ) : resolvedId ? (
            <TicketReview ticketId={resolvedId} onComplete={complete} />
          ) : (
            <View>
              <Text className="text-sm text-zinc-400">
                Choose a sportsbook screenshot or PDF, up to 10 MB. Live tracking uses SportsAPI
                Pro.
              </Text>
              <Action
                label={mode === "live" ? "✓ Live tracking" : "Live tracking"}
                disabled={busy || Boolean(upload.data)}
                onPress={() => setMode("live")}
              />
              <Action
                label={mode === "historical" ? "✓ Historical slip" : "Historical slip"}
                disabled={busy || Boolean(upload.data)}
                onPress={() => setMode("historical")}
              />
              <Action
                label={file ? file.name : "Select screenshot or PDF"}
                disabled={busy || Boolean(upload.data)}
                onPress={() => {
                  void selectFile();
                }}
              />
              <Failure error={selectionError ?? upload.error ?? status.error} />
              {!upload.data && (
                <Action
                  label={busy ? "Uploading…" : "Upload & extract"}
                  disabled={busy || !file}
                  onPress={() => upload.mutate()}
                />
              )}
              {busy && <ActivityIndicator color="#34d399" />}
              {upload.data && (
                <View>
                  {!status.error && <ActivityIndicator color="#34d399" />}
                  <Text className="my-3 text-white">
                    Upload saved · {status.data?.status ?? upload.data.status}
                  </Text>
                  <Action
                    label="Check extraction status"
                    onPress={() => {
                      started.current = Date.now();
                      void status.refetch();
                    }}
                  />
                  <Action
                    label="Select another slip"
                    onPress={() => {
                      upload.reset();
                      setFile(null);
                    }}
                  />
                </View>
              )}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
