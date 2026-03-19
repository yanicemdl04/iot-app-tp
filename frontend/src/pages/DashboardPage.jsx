import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Layout from '../components/Layout';
import Dashboard from '../components/Dashboard';
import { api } from '../services/api';
import wsService from '../services/websocket';
import { useAuth } from '../context/AuthContext';

const FALLBACK_SENSOR_DATA = {
  heartRate: 72,
  vfc: 0,
  temperature: 36.5,
  ecgValue: 0,
  ecgLeadsOff: null,
  heartZone: 0,
  cardioScore: 0,
  spo2: 98,
  latitude: null,
  longitude: null,
  altitude: null,
  speed: 0,
  totalDistance: 0,
  elevationGain: 0,
  lastUpdate: null,
  source: 'Aucune mesure recue',
};

const toNumberOr = (value, fallback) => {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return fallback;
  }
  return Number(value);
};

const buildSensorData = (stats, latestData) => {
  const latest = latestData || null;
  const latestFields = latest?.data || latest;

  return {
    ...FALLBACK_SENSOR_DATA,
    heartRate: toNumberOr(latestFields?.heartRate, Math.round(stats?.averageHeartRate || 72)),
    vfc: toNumberOr(latestFields?.vfc, 0),
    temperature: toNumberOr(latestFields?.temperature, 36.5),
    ecgValue: toNumberOr(latestFields?.ecgValue, 0),
    ecgLeadsOff:
      latestFields?.ecgLeadsOff === undefined || latestFields?.ecgLeadsOff === null
        ? null
        : toNumberOr(latestFields?.ecgLeadsOff, 0),
    heartZone: toNumberOr(latestFields?.heartZone, 0),
    cardioScore: toNumberOr(latestFields?.cardioScore, 0),
    spo2: toNumberOr(latestFields?.spo2, 98),
    latitude: latestFields?.latitude ?? null,
    longitude: latestFields?.longitude ?? null,
    altitude: latestFields?.altitude ?? null,
    speed: toNumberOr(latestFields?.speed, 0),
    totalDistance: toNumberOr(latestFields?.totalDistance, 0),
    elevationGain: toNumberOr(latestFields?.elevationGain, 0),
    lastUpdate: latestFields?.timestamp ? new Date(latestFields.timestamp) : null,
    source: latestFields?.timestamp ? 'Dernieres donnees enregistrees (BDD)' : 'Statistiques cumulees',
  };
};

const mergeLivePayload = (currentData, payload) => {
  const current = currentData || FALLBACK_SENSOR_DATA;
  return {
    ...current,
    heartRate: toNumberOr(payload.heartRate, current.heartRate),
    vfc: toNumberOr(payload.vfc, current.vfc),
    temperature: toNumberOr(payload.temperature, current.temperature),
    spo2: toNumberOr(payload.spo2, current.spo2),
    ecgValue: toNumberOr(payload.ecgValue, current.ecgValue),
    ecgLeadsOff:
      payload.ecgLeadsOff === undefined || payload.ecgLeadsOff === null
        ? current.ecgLeadsOff
        : toNumberOr(payload.ecgLeadsOff, current.ecgLeadsOff ?? 0),
    heartZone: toNumberOr(payload.heartZone, current.heartZone),
    cardioScore: toNumberOr(payload.cardioScore, current.cardioScore),
    latitude: payload.latitude ?? current.latitude,
    longitude: payload.longitude ?? current.longitude,
    altitude: payload.altitude ?? current.altitude,
    speed: toNumberOr(payload.speed, current.speed),
    totalDistance: toNumberOr(payload.totalDistance, current.totalDistance),
    elevationGain: toNumberOr(payload.elevationGain, current.elevationGain),
    lastUpdate: payload.timestamp ? new Date(payload.timestamp) : current.lastUpdate,
    source: 'Donnees temps reel',
  };
};

const DashboardPage = () => {
  const { user } = useAuth();
  const [sensorData, setSensorData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);
  const [activeSession, setActiveSession] = useState(null);
  const [managedAthletes, setManagedAthletes] = useState([]);
  const [selectedAthleteId, setSelectedAthleteId] = useState('');
  const [selectedAthleteName, setSelectedAthleteName] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [wsAuthenticated, setWsAuthenticated] = useState(false);
  const [subscribedSessionId, setSubscribedSessionId] = useState('');
  const [pendingSubscriptionSessionId, setPendingSubscriptionSessionId] = useState('');

  const isPrivileged = useMemo(() => user?.role === 'COACH' || user?.role === 'ADMIN', [user?.role]);
  const isPrivilegedRef = useRef(false);
  const selectedAthleteIdRef = useRef('');
  const subscribedSessionIdRef = useRef('');
  const pendingSubscriptionSessionIdRef = useRef('');
  const activeSessionRef = useRef(null);

  useEffect(() => {
    isPrivilegedRef.current = isPrivileged;
  }, [isPrivileged]);

  useEffect(() => {
    selectedAthleteIdRef.current = selectedAthleteId;
  }, [selectedAthleteId]);

  useEffect(() => {
    subscribedSessionIdRef.current = subscribedSessionId;
  }, [subscribedSessionId]);

  useEffect(() => {
    pendingSubscriptionSessionIdRef.current = pendingSubscriptionSessionId;
  }, [pendingSubscriptionSessionId]);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  const unsubscribeFromSession = useCallback((sessionId) => {
    if (!sessionId) {
      return;
    }
    wsService.send('unsubscribe_session', { sessionId });
    setSubscribedSessionId('');
  }, []);

  const subscribeToSession = useCallback((sessionId) => {
    if (!sessionId || !isPrivilegedRef.current) {
      return;
    }

    const current = subscribedSessionIdRef.current;
    if (current && current !== sessionId) {
      unsubscribeFromSession(current);
    }

    const sent = wsService.send('subscribe_session', { sessionId });
    if (sent) {
      setSubscribedSessionId(sessionId);
      setPendingSubscriptionSessionId('');
      return;
    }

    setPendingSubscriptionSessionId(sessionId);
  }, [unsubscribeFromSession]);

  useEffect(() => {
    if (!wsAuthenticated || !pendingSubscriptionSessionId || !isPrivileged) {
      return;
    }
    subscribeToSession(pendingSubscriptionSessionId);
  }, [isPrivileged, pendingSubscriptionSessionId, subscribeToSession, wsAuthenticated]);

  useEffect(() => {
    let active = true;

    const loadAthleteView = async () => {
      setLoading(true);
      setErrorMessage('');

      try {
        const [statsRes, latestRes] = await Promise.all([
          api.getStatistics({ period: 'daily' }),
          api.getMyLatestSensorData(),
        ]);

        if (!active) return;
        setSensorData(buildSensorData(statsRes?.data, latestRes?.data));
      } catch {
        if (!active) return;
        setSensorData({ ...FALLBACK_SENSOR_DATA });
        setErrorMessage('Impossible de charger les performances enregistrees.');
      } finally {
        if (active) setLoading(false);
      }
    };

    const loadPrivilegedView = async () => {
      setLoading(true);
      setErrorMessage('');
      setSensorData(null);
      setIsLive(false);

      try {
        const athletesRes = await api.getManagedAthletes();
        if (!active) return;
        setManagedAthletes(athletesRes.data || []);
      } catch {
        if (!active) return;
        setManagedAthletes([]);
        setErrorMessage('Impossible de charger la liste des athletes geres.');
      } finally {
        if (active) setLoading(false);
      }
    };

    if (!user) {
      setLoading(false);
      return () => {
        active = false;
      };
    }

    if (isPrivileged) {
      loadPrivilegedView();
    } else {
      loadAthleteView();
    }

    wsService.connect();

    const offConnected = wsService.on('connected', () => {
      if (!active) return;
      setWsAuthenticated(true);
    });

    const offSessionStarted = wsService.on('session_started', (message) => {
      if (!active) return;

      if (isPrivilegedRef.current) {
        const targetAthleteId = selectedAthleteIdRef.current;
        const messageAthleteId = message?.user?.id || '';
        if (!targetAthleteId || messageAthleteId !== targetAthleteId) {
          return;
        }

        setActiveSession({
          id: message.sessionId,
          activityType: message.activityType,
        });
        subscribeToSession(message.sessionId);
        setIsLive(true);
        return;
      }

      setActiveSession({
        id: message.sessionId,
        activityType: message.activityType,
      });
      setIsLive(true);
    });

    const offLiveData = wsService.on('live_sensor_data', (message) => {
      if (!active) return;

      if (isPrivilegedRef.current) {
        const expectedSessionId = subscribedSessionIdRef.current;
        if (!expectedSessionId || message.sessionId !== expectedSessionId) {
          return;
        }
      }

      const payload = message.data || {};
      setSensorData((prev) => mergeLivePayload(prev, payload));
      setIsLive(true);
    });

    const offSessionEnded = wsService.on('session_ended', (message) => {
      if (!active) return;

      if (isPrivilegedRef.current) {
        if (message.sessionId !== activeSessionRef.current?.id) {
          return;
        }
      }

      setIsLive(false);
      setActiveSession(null);
    });

    const offDisconnected = wsService.on('disconnected', () => {
      if (!active) return;
      setIsLive(false);
      setWsAuthenticated(false);
    });

    return () => {
      active = false;
      offConnected();
      offSessionStarted();
      offLiveData();
      offSessionEnded();
      offDisconnected();
      wsService.disconnect();
    };
  }, [isPrivileged, subscribeToSession, user]);

  useEffect(() => {
    let active = true;

    const loadSelectedAthleteData = async () => {
      if (!isPrivileged || !selectedAthleteId) {
        unsubscribeFromSession(subscribedSessionIdRef.current);
        setPendingSubscriptionSessionId('');
        setActiveSession(null);
        setSensorData(null);
        setSelectedAthleteName('');
        setIsLive(false);
        return;
      }

      setLoading(true);
      setErrorMessage('');
      setIsLive(false);

      const athlete = managedAthletes.find((item) => item.id === selectedAthleteId);
      setSelectedAthleteName(athlete ? `${athlete.firstName} ${athlete.lastName}` : '');

      try {
        const [statsRes, latestRes, sessionsRes] = await Promise.all([
          api.getAthleteStatistics(selectedAthleteId, { period: 'daily' }),
          api.getManagedAthleteLatestSensorData(selectedAthleteId),
          api.getAthleteSessions(selectedAthleteId, { limit: 10 }),
        ]);

        if (!active) return;
        setSensorData(buildSensorData(statsRes?.data, latestRes?.data));

        const sessions = sessionsRes?.data || [];
        const runningSession = sessions.find((session) => !session.endTime);

        if (runningSession) {
          setActiveSession({
            id: runningSession.id,
            activityType: runningSession.activityType,
          });
          subscribeToSession(runningSession.id);
        } else {
          unsubscribeFromSession(subscribedSessionIdRef.current);
          setPendingSubscriptionSessionId('');
          setActiveSession(null);
        }
      } catch {
        if (!active) return;
        setSensorData(null);
        setErrorMessage('Impossible de charger les performances de cet athlete.');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSelectedAthleteData();

    return () => {
      active = false;
    };
  }, [isPrivileged, managedAthletes, selectedAthleteId, subscribeToSession, unsubscribeFromSession]);

  const showStatusCard = sensorData && (!isPrivileged || Boolean(selectedAthleteId));
  const dashboardScopeLabel = isPrivileged
    ? `${user?.role === 'ADMIN' ? 'Vue admin' : 'Vue coach'} - Athlete selectionne: ${selectedAthleteName}`
    : 'Mes performances (ATHLETE)';

  return (
    <Layout>
      {isPrivileged && (
        <div className="motion-card" style={{ marginBottom: '1rem' }}>
          <h3>Consultation des performances athletes</h3>
          <p style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
            Selectionnez un athlete attribue pour afficher ses performances.
          </p>

          {managedAthletes.length === 0 ? (
            <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>
              Aucun athlete ne vous est attribue.
            </p>
          ) : (
            <select
              value={selectedAthleteId}
              onChange={(event) => setSelectedAthleteId(event.target.value)}
              style={{
                width: '100%',
                maxWidth: '420px',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.4)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
                padding: '0.6rem 0.75rem',
              }}
            >
              <option value="">Choisir un athlete</option>
              {managedAthletes.map((athlete) => (
                <option key={athlete.id} value={athlete.id}>
                  {athlete.firstName} {athlete.lastName} - {athlete.email}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="motion-card" style={{ marginBottom: '1rem' }}>
          <p style={{ color: '#fca5a5' }}>{errorMessage}</p>
        </div>
      )}

      {showStatusCard && (
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.75rem 1rem',
            background: isLive ? 'rgba(34, 197, 94, 0.1)' : 'rgba(148, 163, 184, 0.1)',
            border: `1px solid ${isLive ? 'rgba(34, 197, 94, 0.3)' : 'rgba(148, 163, 184, 0.3)'}`,
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ color: isLive ? '#22c55e' : '#cbd5e1', fontSize: '0.9rem' }}>
            {isLive ? 'Donnees temps reel' : 'Affichage des dernieres donnees enregistrees'}
          </span>

          {activeSession?.activityType && (
            <span style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>
              Session active: {activeSession.activityType}
            </span>
          )}

          {sensorData.lastUpdate && (
            <span style={{ color: 'rgba(148, 163, 184, 0.7)', fontSize: '0.8rem' }}>
              Mise a jour: {sensorData.lastUpdate.toLocaleTimeString('fr-FR')}
            </span>
          )}
        </div>
      )}

      {loading ? (
        <div className="motion-card">
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Chargement des performances...</p>
        </div>
      ) : isPrivileged && managedAthletes.length > 0 && !selectedAthleteId ? (
        <div className="motion-card">
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>
            Aucun athlete selectionne. Choisissez un athlete pour afficher ses performances.
          </p>
        </div>
      ) : !sensorData ? (
        <div className="motion-card">
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Aucune performance disponible.</p>
        </div>
      ) : (
        <Dashboard
          sensorData={sensorData}
          scopeLabel={dashboardScopeLabel}
          connectionStatus={isLive ? 'Temps reel' : 'Derniere donnee'}
        />
      )}
    </Layout>
  );
};

export default DashboardPage;
