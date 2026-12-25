import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AccountReadyScreen } from './components/AccountReadyScreen';
import { AppShell } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { HistoryReportsView } from './components/HistoryReportsView';
import { InvestigationReportView } from './components/InvestigationReportView';
import { NeuralBackground } from './components/NeuralBackground';
import { NewInvestigationView } from './components/NewInvestigationView';
import { SettingsView } from './components/SettingsView';
import {
  DEFAULT_USER_PROFILE,
  SEED_ACTIVITIES,
  SEED_INVESTIGATIONS,
} from './data/seedData';
import {
  deleteReportFromFirestore,
  listReportSummariesFromFirestore,
  loadUserProfileDoc,
  onFirebaseAuthChange,
  saveReportSummaryToFirestore,
  signOutFirebase,
  toggleSavedReportInFirestore,
  upsertUserProfileDoc,
} from './lib/firebase';
import {
  deleteReportApi,
  fetchHistoryInvestigations,
  getAccessToken,
  loginWithFirebaseIdToken,
  logoutUser,
  searchInvestigationsApi,
  toggleSavedReportApi,
  updateUserProfileApi,
} from './services/apiClient';
import {
  looksLikeVideoUrl,
  normalizeSubmittedUrl,
  validateSearchQuery,
} from './utils/truthlens';
import type {
  ActivityItem,
  Investigation,
  ScreenView,
  UserProfile,
  WorkspaceTab,
} from './types';

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [screen, setScreen] = useState<ScreenView>(() =>
    autostart ? 'workspace' : 'auth'
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('home');
  const [investigationMode, setInvestigationMode] = useState<'url' | 'upload'>('url');
  const [toolFocus, setToolFocus] = useState<string | undefined>(undefined);

  const [user, setUser] = useState<UserProfile>(DEFAULT_USER_PROFILE);
  const [investigations, setInvestigations] = useState<Investigation[]>(() =>
    autostart ? SEED_INVESTIGATIONS : []
  );
  const [activities, setActivities] = useState<ActivityItem[]>(() =>
    autostart ? SEED_ACTIVITIES : []
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRequiresUpload, setSearchRequiresUpload] = useState(false);
  const [queuedInvestigationUrl, setQueuedInvestigationUrl] = useState('');
  const [queuedInvestigationKey, setQueuedInvestigationKey] = useState(0);
  const [activeSearch, setActiveSearch] = useState<{
    query: string;
    results: Investigation[];
    source: 'database' | 'ai-orchestrator';
  } | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [selectedReport, setSelectedReport] = useState<Investigation | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const firebaseUidRef = useRef<string | null>(null);
  const manualAuthInFlightRef = useRef(false);

  const hydrateUserInvestigations = async (fbUid?: string | null) => {
    let backendRecords: Investigation[] = [];
    let cloudRecords: Investigation[] = [];
    try {
      backendRecords = await fetchHistoryInvestigations();
    } catch {
      // Keep current list cleanly if history request cannot complete
    }
    const targetUid = fbUid ?? firebaseUidRef.current;
    if (targetUid) {
      try {
        cloudRecords = await listReportSummariesFromFirestore(targetUid);
      } catch {
        // Non-fatal if Firestore list cannot complete
      }
    }

    const byId = new Map<string, Investigation>();
    for (const item of cloudRecords) {
      byId.set(item.id, item);
    }
    for (const item of backendRecords) {
      byId.set(item.id, item);
    }
    const records = Array.from(byId.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );

    setInvestigations(records);
    const derivedActivities: ActivityItem[] = records.slice(0, 6).map((item) => ({
      id: `act-${item.id}`,
      kind:
        item.result === 'UNREAL' ||
        item.result === 'Manipulated' ||
        item.result === 'Likely False'
          ? 'deepfake'
          : 'completed',
      title:
        item.result === 'UNREAL' ||
        item.result === 'Manipulated' ||
        item.result === 'Likely False'
          ? 'Potential deepfake detected'
          : 'Investigation completed',
      subtitle: item.title,
      timeAgo: item.dateLabel,
      timestamp: item.createdAt,
      investigationId: item.id,
    }));
    setActivities(derivedActivities);
  };

  useEffect(() => {
    if (autostart) return;
    let active = true;
    const unsubscribe = onFirebaseAuthChange(async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        firebaseUidRef.current = null;
        return;
      }
      firebaseUidRef.current = fbUser.uid;
      if (manualAuthInFlightRef.current || getAccessToken()) {
        return;
      }
      try {
        const idToken = await fbUser.getIdToken();
        const authResult = await loginWithFirebaseIdToken(idToken);
        if (!active || manualAuthInFlightRef.current) return;
        let nextUser: UserProfile = {
          ...authResult.user,
          photoUrl: authResult.user.photoUrl || fbUser.photoURL || undefined,
        };
        try {
          const cloudProfile = await loadUserProfileDoc(fbUser.uid);
          if (cloudProfile) {
            nextUser = {
              ...nextUser,
              ...cloudProfile,
              photoUrl: cloudProfile.photoUrl || nextUser.photoUrl,
            };
          } else {
            await upsertUserProfileDoc(fbUser.uid, nextUser);
          }
        } catch {
          // Keep backend profile if Firestore profile read/sync is unavailable
        }
        if (!active) return;
        setUser(nextUser);
        await hydrateUserInvestigations(fbUser.uid);
        if (!active) return;
        setActiveTab('home');
        setScreen('workspace');
      } catch {
        // Leave user on sign-in screen so they can re-authenticate cleanly
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [autostart]);

  const handleCompleteAuth = async (payload: {
    user: UserProfile;
    mode: 'signup' | 'signin';
    firebaseUid?: string;
  }) => {
    manualAuthInFlightRef.current = true;
    try {
      let nextUser = payload.user;
      if (payload.firebaseUid) {
        firebaseUidRef.current = payload.firebaseUid;
        try {
          const cloudProfile = await loadUserProfileDoc(payload.firebaseUid);
          if (cloudProfile) {
            nextUser = {
              ...nextUser,
              ...cloudProfile,
              photoUrl: cloudProfile.photoUrl || nextUser.photoUrl,
            };
          }
        } catch {
          // Keep exchanged profile if Firestore read is unavailable
        }
      }
      setUser(nextUser);
      if (payload.mode === 'signup') {
        setInvestigations([]);
        setActivities([]);
        setUnreadCount(0);
        setScreen('account-ready');
      } else {
        await hydrateUserInvestigations(payload.firebaseUid || null);
        setActiveTab('home');
        setScreen('workspace');
      }
    } finally {
      manualAuthInFlightRef.current = false;
    }
  };

  const handleStartInvestigation = (
    mode: 'url' | 'upload' = 'url',
    focus?: string
  ) => {
    setInvestigationMode(mode);
    setToolFocus(focus);
    setActiveTab('investigations');
    setScreen('workspace');
  };

  const handleAnalysisComplete = (
    created: Investigation,
    meta: {
      sourceUrl?: string;
      fileName?: string;
      thumbnailUrl?: string;
      videoPreviewUrl?: string;
    }
  ) => {
    const merged: Investigation = {
      ...created,
      thumbnailUrl: meta.thumbnailUrl || created.thumbnailUrl,
      videoPreviewUrl: meta.videoPreviewUrl || created.videoPreviewUrl,
      sourceUrl: meta.sourceUrl || created.sourceUrl,
      fileName: meta.fileName || created.fileName,
    };

    const activityKind: ActivityItem['kind'] =
      merged.result === 'UNREAL' ||
      merged.result === 'Manipulated' ||
      merged.result === 'Likely False'
        ? 'deepfake'
        : 'completed';

    const newActivity: ActivityItem = {
      id: `act-${merged.createdAt}`,
      kind: activityKind,
      title:
        activityKind === 'deepfake'
          ? 'Potential deepfake detected'
          : 'Investigation completed',
      subtitle: merged.title,
      timeAgo: 'Just now',
      timestamp: merged.createdAt,
      investigationId: merged.id,
    };

    setInvestigations((prev) => [merged, ...prev]);
    setActivities((prev) => [newActivity, ...prev]);
    setUnreadCount((c) => c + 1);
    setSelectedReport(merged);
    if (firebaseUidRef.current) {
      void saveReportSummaryToFirestore(firebaseUidRef.current, merged).catch(() => {
        // Non-fatal cloud mirror failure
      });
    }
  };

  const handleToggleSaveReport = async (id: string) => {
    let targetTitle = '';
    let nextSaved = false;

    setInvestigations((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          targetTitle = item.title;
          nextSaved = !item.saved;
          return { ...item, saved: nextSaved };
        }
        return item;
      })
    );

    if (selectedReport?.id === id) {
      setSelectedReport((prev) => (prev ? { ...prev, saved: nextSaved } : null));
    }

    if (activeSearch) {
      setActiveSearch((prev) =>
        prev
          ? {
              ...prev,
              results: prev.results.map((item) =>
                item.id === id ? { ...item, saved: nextSaved } : item
              ),
            }
          : null
      );
    }

    if (getAccessToken()) {
      try {
        const res = await toggleSavedReportApi(id);
        nextSaved = res.saved;
        setInvestigations((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, saved: res.saved } : item
          )
        );
        if (activeSearch) {
          setActiveSearch((prev) =>
            prev
              ? {
                  ...prev,
                  results: prev.results.map((item) =>
                    item.id === id ? { ...item, saved: res.saved } : item
                  ),
                }
              : null
          );
        }
      } catch {
        // Revert optimistic update if API denies or fails
        setInvestigations((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, saved: !nextSaved } : item
          )
        );
        return;
      }
    }

    if (firebaseUidRef.current) {
      void toggleSavedReportInFirestore(firebaseUidRef.current, id, nextSaved).catch(
        () => {
          // Non-fatal cloud mirror failure
        }
      );
    }

    if (nextSaved && targetTitle) {
      const now = Date.now();
      setActivities((prev) => [
        {
          id: `act-${now}`,
          kind: 'saved',
          title: 'Report saved',
          subtitle: targetTitle,
          timeAgo: 'Just now',
          timestamp: now,
          investigationId: id,
        },
        ...prev,
      ]);
    }
  };

  const handleDeleteInvestigation = async (id: string) => {
    const snapshot = investigations;
    const activeSnapshot = activeSearch;
    setInvestigations((prev) => prev.filter((item) => item.id !== id));
    if (activeSearch) {
      setActiveSearch((prev) =>
        prev
          ? { ...prev, results: prev.results.filter((item) => item.id !== id) }
          : null
      );
    }
    if (selectedReport?.id === id) {
      setSelectedReport(null);
    }
    if (getAccessToken()) {
      try {
        await deleteReportApi(id);
      } catch {
        setInvestigations(snapshot);
        setActiveSearch(activeSnapshot);
        return;
      }
    }
    if (firebaseUidRef.current) {
      void deleteReportFromFirestore(firebaseUidRef.current, id).catch(() => {
        // Non-fatal cloud mirror failure
      });
    }
  };

  const handleSaveProfile = async (updated: UserProfile) => {
    setUser(updated);
    if (getAccessToken()) {
      try {
        await updateUserProfileApi(updated);
      } catch {
        // Preserve local display if offline
      }
    }
    if (firebaseUidRef.current) {
      void upsertUserProfileDoc(firebaseUidRef.current, updated).catch(() => {
        // Non-fatal cloud mirror failure
      });
    }
    const now = Date.now();
    setActivities((prev) => [
      {
        id: `act-${now}`,
        kind: 'settings',
        title: 'Settings updated',
        subtitle: 'Profile & security preferences',
        timeAgo: 'Just now',
        timestamp: now,
      },
      ...prev,
    ]);
  };

  const handleSearchChange = (nextValue: string) => {
    setSearchQuery(nextValue);
    if (searchError) {
      setSearchError(null);
      setSearchRequiresUpload(false);
    }
    if (activeSearch && nextValue.trim() !== activeSearch.query) {
      setActiveSearch(null);
    }
  };

  const handleClearSearch = () => {
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setSearchQuery('');
    setSearchError(null);
    setSearchRequiresUpload(false);
    setActiveSearch(null);
    setSearchLoading(false);
  };

  const handleUploadVideoFromSearch = () => {
    setSearchError(null);
    setSearchRequiresUpload(false);
    setSelectedReport(null);
    setInvestigationMode('upload');
    setToolFocus(undefined);
    setActiveTab('investigations');
    setScreen('workspace');
  };

  const handleSearchSubmit = async (): Promise<boolean> => {
    const validation = validateSearchQuery(searchQuery);
    if (!validation.valid) {
      setSearchRequiresUpload(false);
      setSearchError(
        validation.error || 'Please enter a topic, claim, or URL to search.'
      );
      return false;
    }

    const normalizedQuery = normalizeSubmittedUrl(validation.query);
    const isVideoUrl = looksLikeVideoUrl(normalizedQuery);

    setSearchError(null);
    setSearchRequiresUpload(false);
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearchLoading(true);

    try {
      // For video URLs (YouTube, Instagram, TikTok, etc.), check saved reports first;
      // if none match, hand off to the live 8-stage Investigation Process view.
      if (isVideoUrl) {
        const dbCheck = await searchInvestigationsApi(normalizedQuery, {
          signal: controller.signal,
          skipAi: true,
        });
        if (controller.signal.aborted) {
          return false;
        }
        if (dbCheck.results && dbCheck.results.length > 0) {
          setActiveSearch({
            query: normalizedQuery,
            results: dbCheck.results,
            source: 'database',
          });
          setSelectedReport(null);
          setActiveTab('history');
          return true;
        }
        setSelectedReport(null);
        setInvestigationMode('url');
        setToolFocus(undefined);
        setQueuedInvestigationUrl(normalizedQuery);
        setQueuedInvestigationKey((k) => k + 1);
        setActiveTab('investigations');
        return true;
      }

      const response = await searchInvestigationsApi(normalizedQuery, {
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return false;
      }

      if (response.aiInvestigation) {
        const created = response.aiInvestigation;
        const activityKind: ActivityItem['kind'] =
          created.result === 'Manipulated' || created.result === 'Likely False'
            ? 'deepfake'
            : 'completed';

        setInvestigations((prev) => [
          created,
          ...prev.filter((item) => item.id !== created.id),
        ]);
        setActivities((prev) => [
          {
            id: `act-search-${created.createdAt}`,
            kind: activityKind,
            title:
              activityKind === 'deepfake'
                ? 'Potential deepfake detected'
                : 'Search verification completed',
            subtitle: created.title,
            timeAgo: 'Just now',
            timestamp: created.createdAt,
            investigationId: created.id,
          },
          ...prev,
        ]);
        setUnreadCount((c) => c + 1);
      }

      setActiveSearch({
        query: normalizedQuery,
        results: response.results || [],
        source: response.source,
      });
      setSelectedReport(null);
      setActiveTab('history');
      return true;
    } catch (err: unknown) {
      if (
        controller.signal.aborted &&
        searchAbortRef.current !== controller
      ) {
        return false;
      }
      const apiErr = err as Error & {
        errorCode?: string;
        requiresUpload?: boolean;
      };
      const needsUpload =
        Boolean(apiErr?.requiresUpload) ||
        apiErr?.errorCode === 'VIDEO_ACCESS_UNAVAILABLE' ||
        (err instanceof Error && err.message.includes('Video access unavailable'));
      setSearchRequiresUpload(needsUpload);
      setSearchError(
        err instanceof Error
          ? err.message
          : 'Unable to complete search right now. Please try again.'
      );
      return false;
    } finally {
      if (searchAbortRef.current === controller) {
        setSearchLoading(false);
      }
    }
  };

  const handleSignOut = async () => {
    await Promise.allSettled([logoutUser(), signOutFirebase()]);
    firebaseUidRef.current = null;
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setUser(DEFAULT_USER_PROFILE);
    setInvestigations([]);
    setActivities([]);
    setSelectedReport(null);
    setSearchQuery('');
    setSearchError(null);
    setSearchRequiresUpload(false);
    setQueuedInvestigationUrl('');
    setActiveSearch(null);
    setSearchLoading(false);
    setUnreadCount(0);
    setScreen('auth');
    setActiveTab('home');
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#020813] text-white relative">
        <NeuralBackground />

        <AnimatePresence mode="wait">
          {screen === 'auth' && (
            <motion.div
              key="screen-auth"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <AuthScreen onCompleteAuth={handleCompleteAuth} />
            </motion.div>
          )}

          {screen === 'account-ready' && (
            <motion.div
              key="screen-ready"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <AccountReadyScreen
                userName={user.fullName}
                onStartVerifying={() => {
                  setInvestigationMode('url');
                  setToolFocus(undefined);
                  setActiveTab('investigations');
                  setScreen('workspace');
                }}
                onExplorePlatform={() => {
                  setActiveTab('home');
                  setScreen('workspace');
                }}
              />
            </motion.div>
          )}

          {screen === 'workspace' && (
            <motion.div
              key="screen-workspace"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <AppShell
                activeTab={selectedReport ? 'reports' : activeTab}
                onSelectTab={(tab) => {
                  setSelectedReport(null);
                  setQueuedInvestigationUrl('');
                  if (tab === 'investigations') {
                    setToolFocus(undefined);
                  }
                  setActiveTab(tab);
                }}
                user={user}
                searchQuery={searchQuery}
                onSearchChange={handleSearchChange}
                onSearchSubmit={handleSearchSubmit}
                onClearSearchError={() => {
                  setSearchError(null);
                  setSearchRequiresUpload(false);
                }}
                searchLoading={searchLoading}
                searchError={searchError}
                searchRequiresUpload={searchRequiresUpload}
                onUploadVideoFromSearch={handleUploadVideoFromSearch}
                activities={activities}
                unreadCount={unreadCount}
                onClearNotifications={() => setUnreadCount(0)}
                onSignOut={handleSignOut}
                activeReport={selectedReport}
                onDismissActiveReport={() => setSelectedReport(null)}
              >
                <AnimatePresence mode="wait">
                  {selectedReport ? (
                    <motion.div
                      key={`report-${selectedReport.id}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      <InvestigationReportView
                        investigation={selectedReport}
                        backLabel={
                          activeTab === 'history'
                            ? 'Back to History'
                            : activeTab === 'home'
                              ? 'Back to Dashboard'
                              : activeTab === 'reports'
                                ? 'Back to Reports'
                                : 'Back to Investigation'
                        }
                        onBack={() => setSelectedReport(null)}
                        onNavigateReports={() => {
                          setSelectedReport(null);
                          setActiveTab('reports');
                        }}
                        onToggleSave={handleToggleSaveReport}
                      />
                    </motion.div>
                  ) : activeTab === 'home' ? (
                    <motion.div
                      key="tab-home"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      <DashboardView
                        investigations={investigations}
                        activities={activities}
                        searchQuery={searchQuery}
                        onStartInvestigation={handleStartInvestigation}
                        onNavigateTab={setActiveTab}
                        onOpenReport={setSelectedReport}
                        onToggleSave={handleToggleSaveReport}
                        onDeleteInvestigation={handleDeleteInvestigation}
                      />
                    </motion.div>
                  ) : activeTab === 'investigations' ? (
                    <motion.div
                      key="tab-investigations"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      <NewInvestigationView
                        initialMode={investigationMode}
                        initialUrl={queuedInvestigationUrl}
                        autoStartKey={queuedInvestigationKey}
                        onConsumeQueuedUrl={() => setQueuedInvestigationUrl('')}
                        toolFocus={toolFocus}
                        onAnalysisComplete={handleAnalysisComplete}
                      />
                    </motion.div>
                  ) : activeTab === 'history' || activeTab === 'reports' ? (
                    <motion.div
                      key={`tab-${activeTab}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      <HistoryReportsView
                        mode={activeTab}
                        investigations={investigations}
                        searchQuery={searchQuery}
                        activeSearch={activeSearch}
                        onClearSearch={handleClearSearch}
                        onStartNew={() => handleStartInvestigation('url')}
                        onOpenReport={setSelectedReport}
                        onToggleSave={handleToggleSaveReport}
                        onDelete={handleDeleteInvestigation}
                      />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="tab-settings"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      <SettingsView
                        user={user}
                        onSaveProfile={handleSaveProfile}
                        onSignOut={handleSignOut}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </AppShell>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
