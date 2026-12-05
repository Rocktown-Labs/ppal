import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useCallback, useMemo, useState } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TicketIntake } from "@/components/ticket-intake";
import { GlassCard } from "@/components/ui/glass-card";
import { HapticPressable } from "@/components/ui/haptic-pressable";
import { LegProgressRow } from "@/components/ui/leg-progress-row";
import { StatusBadge } from "@/components/ui/status-badge";
import { TicketDetailModal } from "@/components/ui/ticket-detail-modal";
import type { MobileTicket } from "@/lib/api-client";
import { useDashboardData } from "@/lib/api-client";
import { useAppState } from "@/lib/app-state";

type FilterTab = "all" | "live" | "needs_review" | "scheduled" | "won" | "lost";

const TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "all", label: "All Slips" },
  { id: "live", label: "Live" },
  { id: "needs_review", label: "Needs Review" },
  { id: "scheduled", label: "Scheduled" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
];

export default function TicketsScreen() {
  const { isUploadModalOpen, setIsUploadModalOpen } = useAppState();
  const { data, error, isLoading, isRefetching, refetch } = useDashboardData();
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  // Accordion state: closed by default until tapped
  const [expandedTickets, setExpandedTickets] = useState<Record<string, boolean>>({});

  // Ticket ID Detail Modal state
  const [selectedTicket, setSelectedTicket] = useState<MobileTicket | null>(null);

  const [reviewTicketId, setReviewTicketId] = useState<string | undefined>();

  const tickets = data?.tickets ?? [];

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  const toggleExpand = (ticketId: string) => {
    Haptics.selectionAsync().catch(() => {});
    setExpandedTickets((prev) => ({
      ...prev,
      [ticketId]: !prev[ticketId],
    }));
  };

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (activeTab !== "all" && t.status !== activeTab) {
        return false;
      }
      if (searchQuery.trim().length > 0) {
        const q = searchQuery.toLowerCase();
        const matchesSource = t.sourceName.toLowerCase().includes(q);
        const matchesEvent = t.sportsEvent.toLowerCase().includes(q);
        const matchesLeg = t.legs?.some(
          (l) =>
            l.subjectName.toLowerCase().includes(q) || l.rawDescription.toLowerCase().includes(q),
        );
        return matchesSource || matchesEvent || matchesLeg;
      }
      return true;
    });
  }, [tickets, activeTab, searchQuery]);

  return (
    <SafeAreaView className="flex-1 bg-zinc-950" style={{ backgroundColor: "#09090b", flex: 1 }}>
      <ScrollView
        className="flex-1 px-4"
        contentContainerStyle={{
          paddingBottom: Platform.OS === "ios" ? 110 : 90,
          paddingTop: 12,
        }}
        refreshControl={
          <RefreshControl
            onRefresh={onRefresh}
            refreshing={refreshing || isRefetching}
            tintColor="#34d399"
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {isLoading && <Text className="p-4 text-zinc-400">Loading tickets…</Text>}
        {error && (
          <View className="p-4">
            <Text accessibilityRole="alert" className="text-rose-400">
              {error.message}
            </Text>
            <HapticPressable
              onPress={() => {
                void refetch();
              }}
            >
              <Text className="mt-2 text-emerald-400">Retry loading tickets</Text>
            </HapticPressable>
          </View>
        )}
        {/* Header: Title is "My Tickets" without refresh/upload buttons */}
        <View className="mb-4">
          <Text className="text-[11px] font-bold tracking-widest text-emerald-400 uppercase">
            BET HISTORY & VAULT
          </Text>
          <Text className="mt-0.5 text-2xl font-black tracking-tight text-white">My Tickets</Text>
          <Text className="mt-1 text-xs text-zinc-400">
            Archive of all uploaded slips, live tracking records, and settled bets
          </Text>
        </View>

        {/* Filter Pills */}
        <View className="mb-3">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <HapticPressable
                  key={tab.id}
                  className={`rounded-full px-3.5 py-1.5 ${
                    active ? "bg-zinc-800" : "bg-transparent"
                  }`}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setActiveTab(tab.id);
                  }}
                >
                  <Text
                    className={`text-xs font-semibold ${active ? "text-white" : "text-zinc-500"}`}
                  >
                    {tab.label}
                  </Text>
                </HapticPressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Search Input Bar */}
        <View className="mb-4 flex-row items-center rounded-xl border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
          <Ionicons name="search" size={16} color="#71717a" />
          <TextInput
            placeholder="Search by player, team, or sportsbook..."
            placeholderTextColor="#71717a"
            className="ml-2.5 flex-1 text-xs text-white"
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={{ fontSize: 16 }}
          />
          {searchQuery.length > 0 && (
            <HapticPressable onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={16} color="#71717a" />
            </HapticPressable>
          )}
        </View>

        {/* Tickets List: Condensed Cards (Closed by default until tapped) */}
        {filteredTickets.length > 0 ? (
          filteredTickets.map((ticket) => {
            const legs = ticket.legs ?? [];
            const isExpanded = expandedTickets[ticket.id] ?? false;
            const wonLegs = legs.filter((l) => l.status === "won").length;

            return (
              <GlassCard
                key={ticket.id}
                className="mb-3 overflow-hidden p-3.5"
                variant={ticket.status === "live" ? "accent" : "default"}
              >
                {/* Condensed Header Row */}
                <HapticPressable
                  className="flex-row items-start justify-between"
                  onPress={() => toggleExpand(ticket.id)}
                >
                  <View className="flex-1 pr-2">
                    <View className="flex-row items-center gap-2">
                      <Text className="text-sm font-bold text-white">{ticket.sourceName}</Text>
                      <View className="rounded bg-zinc-800 px-1.5 py-0.5">
                        <Text className="font-mono text-[10px] font-bold text-zinc-300 uppercase">
                          {ticket.ticketType}
                        </Text>
                      </View>
                    </View>
                    <Text className="mt-0.5 text-xs text-zinc-400">{ticket.sportsEvent}</Text>
                  </View>

                  <View className="items-end gap-1.5">
                    <StatusBadge status={ticket.status} />
                    <View className="flex-row items-center gap-1">
                      <Text className="text-[10px] text-zinc-500">
                        {isExpanded ? "Collapse" : "Tap to expand"}
                      </Text>
                      <Ionicons
                        name={isExpanded ? "chevron-up" : "chevron-down"}
                        size={13}
                        color="#71717a"
                      />
                    </View>
                  </View>
                </HapticPressable>

                {/* Progress / Status Summary */}
                <View className="mt-2.5 flex-row items-center justify-between border-t border-zinc-800/80 pt-2">
                  <Text className="font-mono text-[11px] text-zinc-400">
                    {wonLegs}/{legs.length} Legs Settled
                  </Text>
                  <HapticPressable
                    className="flex-row items-center gap-1"
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      if (ticket.status === "needs_review") {
                        setReviewTicketId(ticket.id);
                      } else {
                        setSelectedTicket(ticket);
                      }
                    }}
                  >
                    <Text className="text-[10px] font-bold text-emerald-400">
                      {ticket.status === "needs_review" ? "Review Ticket" : "Ticket ID Details"}
                    </Text>
                    <Ionicons name="arrow-forward" size={10} color="#34d399" />
                  </HapticPressable>
                </View>

                {/* Segmented Leg Pills */}
                <View className="my-2 flex-row gap-1">
                  {legs.map((leg) => {
                    let barColor = "bg-zinc-800";
                    if (leg.status === "won") barColor = "bg-emerald-400";
                    if (leg.status === "lost") barColor = "bg-rose-500";
                    if (leg.status === "live") barColor = "bg-amber-400";

                    return (
                      <View key={leg.id} className={`h-1.5 flex-1 rounded-full ${barColor}`} />
                    );
                  })}
                </View>

                {/* Expanded Accordion: Only shown when tapped */}
                {isExpanded && (
                  <View className="mt-2 border-t border-zinc-800/60 pt-2">
                    {legs.map((leg) => (
                      <LegProgressRow key={leg.id} leg={leg} />
                    ))}
                  </View>
                )}
              </GlassCard>
            );
          })
        ) : !isLoading && !error ? (
          /* Empty State */
          <View className="items-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-12 text-center">
            <View className="mb-4 size-14 items-center justify-center rounded-2xl bg-zinc-800/80">
              <Ionicons name="ticket-outline" size={28} color="#a1a1aa" />
            </View>
            <Text className="text-base font-bold text-white">No tickets found</Text>
            <Text className="mt-1 mb-5 text-center text-xs leading-relaxed text-zinc-400">
              {searchQuery
                ? `No slips match "${searchQuery}". Try clearing search.`
                : "Double-tap the Tickets icon on the bottom nav to upload a slip."}
            </Text>
            <HapticPressable
              className="flex-row items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 shadow-lg shadow-emerald-500/25"
              onPress={() => {
                setIsUploadModalOpen(true);
              }}
            >
              <Ionicons name="add" size={18} color="#09090b" />
              <Text className="text-xs font-bold text-zinc-950">Upload Bet Slip</Text>
            </HapticPressable>
          </View>
        ) : null}
      </ScrollView>

      {(isUploadModalOpen || reviewTicketId) && (
        <TicketIntake
          visible
          ticketId={reviewTicketId}
          onClose={() => {
            setIsUploadModalOpen(false);
            setReviewTicketId(undefined);
          }}
        />
      )}

      {/* TICKET ID DETAIL PAGE MODAL */}
      <TicketDetailModal
        onClose={() => setSelectedTicket(null)}
        ticket={selectedTicket}
        visible={selectedTicket !== null}
      />
    </SafeAreaView>
  );
}
