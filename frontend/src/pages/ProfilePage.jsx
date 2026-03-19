import { useEffect, useMemo, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { api } from '../services/api';

const initialCreateForm = {
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  role: 'ATHLETE',
  coachId: '',
};

const initialDeviceProvisionForm = {
  ssid: '',
  password: '',
  serverIP: '',
  serverPort: '3000',
};

const ProfilePage = () => {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const [coaches, setCoaches] = useState([]);
  const [athletes, setAthletes] = useState([]);
  const [createForm, setCreateForm] = useState(initialCreateForm);
  const [adminMessage, setAdminMessage] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);
  const [bulkCoachId, setBulkCoachId] = useState('');
  const [bulkAthleteIds, setBulkAthleteIds] = useState([]);
  const [pairingCode, setPairingCode] = useState('');
  const [pairingVerifier, setPairingVerifier] = useState('');
  const [pairingExpiresAt, setPairingExpiresAt] = useState('');
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingMessage, setPairingMessage] = useState('');
  const [deviceForm, setDeviceForm] = useState(() => ({
    ...initialDeviceProvisionForm,
    serverIP: typeof window !== 'undefined' ? window.location.hostname || '' : '',
  }));
  const [deviceMessage, setDeviceMessage] = useState('');
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialBusy, setSerialBusy] = useState(false);
  const [serialLogs, setSerialLogs] = useState([]);

  const serialPortRef = useRef(null);
  const serialReaderRef = useRef(null);
  const serialWriterRef = useRef(null);
  const serialReadBufferRef = useRef('');

  const isAdmin = useMemo(() => profile?.role === 'ADMIN', [profile?.role]);
  const isAthlete = useMemo(() => profile?.role === 'ATHLETE', [profile?.role]);

  const loadAdminData = async () => {
    const [coachesRes, athletesRes] = await Promise.all([
      api.adminGetCoaches(),
      api.adminGetAthletes(),
    ]);
    setCoaches(coachesRes.data || []);
    setAthletes(athletesRes.data || []);
  };

  useEffect(() => {
    let active = true;
    api
      .getProfile()
      .then(async (res) => {
        if (!active) return;
        setProfile(res.data);
        if (res.data?.role === 'ADMIN') {
          await loadAdminData();
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleCreateFormChange = (field, value) => {
    setCreateForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleCreateUser = async (event) => {
    event.preventDefault();
    setAdminMessage('');
    setAdminLoading(true);
    try {
      const payload = {
        firstName: createForm.firstName.trim(),
        lastName: createForm.lastName.trim(),
        email: createForm.email.trim().toLowerCase(),
        password: createForm.password,
        role: createForm.role,
        coachId: createForm.role === 'ATHLETE' && createForm.coachId ? createForm.coachId : null,
      };

      await api.adminCreateUser(payload);
      setCreateForm(initialCreateForm);
      await loadAdminData();
      setAdminMessage('Utilisateur créé avec succès.');
    } catch (error) {
      setAdminMessage(error.message || 'Erreur lors de la création utilisateur.');
    } finally {
      setAdminLoading(false);
    }
  };

  const handleAssignSingle = async (athleteId, coachId) => {
    setAdminMessage('');
    setAdminLoading(true);
    try {
      await api.adminAssignCoachToAthlete(athleteId, coachId || null);
      await loadAdminData();
      setAdminMessage('Attribution mise à jour.');
    } catch (error) {
      setAdminMessage(error.message || 'Erreur lors de l’attribution.');
    } finally {
      setAdminLoading(false);
    }
  };

  const handleBulkToggleAthlete = (athleteId) => {
    setBulkAthleteIds((prev) =>
      prev.includes(athleteId) ? prev.filter((id) => id !== athleteId) : [...prev, athleteId]
    );
  };

  const handleBulkAssign = async () => {
    if (bulkAthleteIds.length === 0) {
      setAdminMessage('Sélectionnez au moins un athlète.');
      return;
    }

    setAdminMessage('');
    setAdminLoading(true);
    try {
      await api.adminAssignCoachToAthletes(bulkCoachId || null, bulkAthleteIds);
      setBulkAthleteIds([]);
      await loadAdminData();
      setAdminMessage('Attribution en lot effectuée.');
    } catch (error) {
      setAdminMessage(error.message || 'Erreur lors de l’attribution en lot.');
    } finally {
      setAdminLoading(false);
    }
  };

  const handleGeneratePairCode = async () => {
    setPairingLoading(true);
    setPairingMessage('');
    try {
      const response = await api.generateDevicePairCode();
      const code = response?.data?.pairCode || '';
      const verifier = response?.data?.pairVerifier || '';
      const expiresAtRaw = response?.data?.expiresAt;
      setPairingCode(code);
      setPairingVerifier(verifier);
      setPairingExpiresAt(expiresAtRaw ? new Date(expiresAtRaw).toLocaleString('fr-FR') : '');
      setPairingMessage('Code + verificateur generes. Vous pouvez les envoyer automatiquement via "Configurer et appairer".');
    } catch (error) {
      setPairingMessage(error.message || 'Impossible de generer le code d appairage.');
    } finally {
      setPairingLoading(false);
    }
  };

  const appendSerialLog = (line) => {
    if (!line) {
      return;
    }
    setSerialLogs((prev) => {
      const next = [...prev, line];
      return next.slice(-40);
    });
  };

  const closeSerialConnection = async () => {
    try {
      if (serialReaderRef.current) {
        try {
          await serialReaderRef.current.cancel();
        } catch {
          // Ignore cancel failure
        }
        try {
          serialReaderRef.current.releaseLock();
        } catch {
          // Ignore release failure
        }
      }
      serialReaderRef.current = null;

      if (serialWriterRef.current) {
        try {
          serialWriterRef.current.releaseLock();
        } catch {
          // Ignore release failure
        }
      }
      serialWriterRef.current = null;

      if (serialPortRef.current) {
        try {
          await serialPortRef.current.close();
        } catch {
          // Ignore close failure
        }
      }
      serialPortRef.current = null;
    } finally {
      setSerialConnected(false);
    }
  };

  const startSerialReadLoop = async () => {
    const port = serialPortRef.current;
    if (!port?.readable) {
      return;
    }

    const decoder = new TextDecoder();
    const reader = port.readable.getReader();
    serialReaderRef.current = reader;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }

        if (!value) {
          continue;
        }

        serialReadBufferRef.current += decoder.decode(value, { stream: true });
        const lines = serialReadBufferRef.current.split('\n');
        serialReadBufferRef.current = lines.pop() || '';
        lines.forEach((line) => appendSerialLog(line.trim()));
      }
    } catch {
      appendSerialLog('[Serial] Connexion interrompue.');
    } finally {
      if (serialReaderRef.current === reader) {
        serialReaderRef.current = null;
      }
      try {
        reader.releaseLock();
      } catch {
        // Ignore release failure
      }
      setSerialConnected(false);
    }
  };

  const connectDevicePort = async () => {
    if (!('serial' in navigator)) {
      setDeviceMessage('Web Serial non supporte. Utilisez Chrome/Edge recent (HTTPS ou localhost).');
      return;
    }

    const formatSerialError = (error) => {
      const raw = String(error?.message || '');
      if (raw.toLowerCase().includes('failed to open serial port')) {
        return 'Impossible d ouvrir le port serie. Fermez le Moniteur Serie de l IDE (ou tout terminal COM), puis reessayez.';
      }
      if (raw.toLowerCase().includes('access denied') || raw.toLowerCase().includes('permission')) {
        return 'Acces refuse au port serie. Verifiez les permissions navigateur/systeme puis reessayez.';
      }
      return raw || 'Impossible de se connecter au port serie.';
    };

    setDeviceMessage('');
    try {
      const grantedPorts = await navigator.serial.getPorts();
      const port = grantedPorts[0] || await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      serialPortRef.current = port;
      serialWriterRef.current = port.writable?.getWriter() || null;
      serialReadBufferRef.current = '';
      setSerialConnected(true);
      appendSerialLog('[Serial] Connecte au dispositif.');
      startSerialReadLoop();
    } catch (error) {
      setDeviceMessage(formatSerialError(error));
    }
  };

  const sendSerialCommand = async (payload) => {
    if (!serialConnected || !serialWriterRef.current) {
      throw new Error('Dispositif non connecte en USB.');
    }

    const encoder = new TextEncoder();
    const message = `${JSON.stringify(payload)}\n`;
    await serialWriterRef.current.write(encoder.encode(message));
    appendSerialLog(`[Envoye] ${JSON.stringify(payload)}`);
  };

  const handleProvisionFormChange = (field, value) => {
    setDeviceForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleProvisionDevice = async () => {
    if (!serialConnected) {
      setDeviceMessage('Connectez d abord le dispositif via USB.');
      return;
    }

    const ssid = deviceForm.ssid.trim();
    const serverIP = deviceForm.serverIP.trim();
    const serverPort = Number.parseInt(deviceForm.serverPort, 10);
    if (!ssid || !serverIP || !Number.isInteger(serverPort) || serverPort <= 0 || serverPort > 65535) {
      setDeviceMessage('Renseignez SSID, serveur (IP ou domaine) et port valides.');
      return;
    }

    setSerialBusy(true);
    setDeviceMessage('');
    try {
      const pairRes = await api.generateDevicePairCode();
      const nextPairCode = pairRes?.data?.pairCode || '';
      const nextPairVerifier = pairRes?.data?.pairVerifier || '';
      const expiresAtRaw = pairRes?.data?.expiresAt;
      setPairingCode(nextPairCode);
      setPairingVerifier(nextPairVerifier);
      setPairingExpiresAt(expiresAtRaw ? new Date(expiresAtRaw).toLocaleString('fr-FR') : '');

      await sendSerialCommand({
        type: 'provision',
        ssid,
        password: deviceForm.password,
        serverIP,
        serverPort,
        pairCode: nextPairCode,
        pairVerifier: nextPairVerifier,
      });

      setDeviceMessage('Configuration envoyee. Le dispositif tente la connexion WiFi, appairage et synchronisation.');
    } catch (error) {
      setDeviceMessage(error?.message || 'Echec de provisioning du dispositif.');
    } finally {
      setSerialBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      closeSerialConnection();
    };
  }, []);

  return (
    <Layout>
      <div className="motion-card" style={{ marginBottom: '1rem' }}>
        <h3>Profil utilisateur</h3>
        {loading ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Chargement du profil...</p>
        ) : !profile ? (
          <p style={{ color: 'rgba(248, 113, 113, 0.9)' }}>Impossible de charger le profil.</p>
        ) : (
          <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div>
              <span style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>Nom complet</span>
              <div style={{ color: '#f9fafb', fontWeight: 500 }}>
                {profile.firstName} {profile.lastName}
              </div>
            </div>
            <div>
              <span style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>Adresse e-mail</span>
              <div style={{ color: '#f9fafb' }}>{profile.email}</div>
            </div>
            <div>
              <span style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>Rôle</span>
              <div style={{ color: '#f9fafb' }}>{profile.role}</div>
            </div>
            {profile.coach && (
              <div>
                <span style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>Coach référent</span>
                <div style={{ color: '#f9fafb' }}>
                  {profile.coach.firstName} {profile.coach.lastName} ({profile.coach.email})
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {isAthlete && (
        <div className="motion-card" style={{ marginBottom: '1rem' }}>
          <h3>Provisioning dispositif ESP32 (sans IDE)</h3>
          <p style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
            Connectez le dispositif en USB, puis envoyez ici WiFi, serveur et appairage automatiquement.
          </p>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
            <button
              type="button"
              onClick={connectDevicePort}
              disabled={serialConnected || serialBusy}
              style={{
                borderRadius: '999px',
                border: '1px solid rgba(34, 197, 94, 0.5)',
                background: 'rgba(34, 197, 94, 0.2)',
                color: '#bbf7d0',
                padding: '0.45rem 1rem',
                cursor: serialConnected || serialBusy ? 'not-allowed' : 'pointer',
              }}
            >
              {serialConnected ? 'USB connecte' : 'Connecter en USB'}
            </button>

            <button
              type="button"
              onClick={closeSerialConnection}
              disabled={!serialConnected || serialBusy}
              style={{
                borderRadius: '999px',
                border: '1px solid rgba(248, 113, 113, 0.5)',
                background: 'rgba(248, 113, 113, 0.18)',
                color: '#fecaca',
                padding: '0.45rem 1rem',
                cursor: !serialConnected || serialBusy ? 'not-allowed' : 'pointer',
              }}
            >
              Deconnecter USB
            </button>
          </div>

          <div style={{ display: 'grid', gap: '0.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: '0.85rem' }}>
            <input
              type="text"
              placeholder="SSID WiFi"
              value={deviceForm.ssid}
              onChange={(e) => handleProvisionFormChange('ssid', e.target.value)}
              style={{
                padding: '0.6rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.6)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
              }}
            />
            <input
              type="password"
              placeholder="Mot de passe WiFi"
              value={deviceForm.password}
              onChange={(e) => handleProvisionFormChange('password', e.target.value)}
              style={{
                padding: '0.6rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.6)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
              }}
            />
            <input
              type="text"
              placeholder="Serveur (IP ou domaine)"
              value={deviceForm.serverIP}
              onChange={(e) => handleProvisionFormChange('serverIP', e.target.value)}
              style={{
                padding: '0.6rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.6)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
              }}
            />
            <input
              type="number"
              placeholder="Server Port"
              value={deviceForm.serverPort}
              onChange={(e) => handleProvisionFormChange('serverPort', e.target.value)}
              style={{
                padding: '0.6rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.6)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
            <button
              type="button"
              onClick={handleProvisionDevice}
              disabled={serialBusy || !serialConnected}
              style={{
                borderRadius: '999px',
                border: '1px solid rgba(59, 130, 246, 0.5)',
                background: 'rgba(59, 130, 246, 0.2)',
                color: '#dbeafe',
                padding: '0.45rem 1rem',
                cursor: serialBusy || !serialConnected ? 'not-allowed' : 'pointer',
              }}
            >
              {serialBusy ? 'Envoi...' : 'Configurer et appairer'}
            </button>
            <button
              type="button"
              onClick={handleGeneratePairCode}
              disabled={pairingLoading}
              style={{
                borderRadius: '999px',
                border: '1px solid rgba(59, 130, 246, 0.5)',
                background: 'rgba(59, 130, 246, 0.2)',
                color: '#dbeafe',
                padding: '0.45rem 1rem',
                cursor: pairingLoading ? 'not-allowed' : 'pointer',
              }}
            >
              {pairingLoading ? 'Generation...' : 'Generer code uniquement'}
            </button>
          </div>

          {pairingCode && (
            <div style={{ marginTop: '0.85rem', display: 'grid', gap: '0.35rem' }}>
              <div style={{ color: '#f9fafb', fontSize: '1.25rem', fontWeight: 700, letterSpacing: '0.12em' }}>
                {pairingCode}
              </div>
              {pairingVerifier && (
                <div style={{ color: '#bfdbfe', fontSize: '1.1rem', fontWeight: 700, letterSpacing: '0.12em' }}>
                  Verificateur: {pairingVerifier}
                </div>
              )}
              {pairingExpiresAt && (
                <div style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>
                  Expire le: {pairingExpiresAt}
                </div>
              )}
            </div>
          )}

          {serialLogs.length > 0 && (
            <div
              style={{
                marginTop: '0.85rem',
                border: '1px solid rgba(148, 163, 184, 0.35)',
                borderRadius: '8px',
                background: 'rgba(2, 6, 23, 0.75)',
                padding: '0.65rem',
                maxHeight: '180px',
                overflowY: 'auto',
                fontFamily: 'monospace',
                fontSize: '0.8rem',
                color: '#cbd5e1',
              }}
            >
              {serialLogs.map((line, index) => (
                <div key={`${line}-${index}`}>{line}</div>
              ))}
            </div>
          )}

          {(pairingMessage || deviceMessage) && (
            <p style={{ marginTop: '0.7rem', color: 'rgba(148, 163, 184, 0.95)', fontSize: '0.9rem' }}>
              {[pairingMessage, deviceMessage].filter(Boolean).join(' ')}
            </p>
          )}
        </div>
      )}

      {isAdmin && (
        <>
          <div className="motion-card" style={{ marginBottom: '1rem' }}>
            <h3>Administration des comptes</h3>
            <p style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
              Seul un compte ADMIN peut créer des comptes ATHLETE, COACH ou ADMIN.
            </p>

            <form onSubmit={handleCreateUser} style={{ display: 'grid', gap: '0.7rem' }}>
              <div style={{ display: 'grid', gap: '0.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                <input
                  type="text"
                  placeholder="Prénom"
                  value={createForm.firstName}
                  onChange={(e) => handleCreateFormChange('firstName', e.target.value)}
                  required
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(148, 163, 184, 0.6)',
                    background: 'rgba(15, 23, 42, 0.8)',
                    color: '#f9fafb',
                  }}
                />
                <input
                  type="text"
                  placeholder="Nom"
                  value={createForm.lastName}
                  onChange={(e) => handleCreateFormChange('lastName', e.target.value)}
                  required
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(148, 163, 184, 0.6)',
                    background: 'rgba(15, 23, 42, 0.8)',
                    color: '#f9fafb',
                  }}
                />
                <input
                  type="email"
                  placeholder="Email"
                  value={createForm.email}
                  onChange={(e) => handleCreateFormChange('email', e.target.value)}
                  required
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(148, 163, 184, 0.6)',
                    background: 'rgba(15, 23, 42, 0.8)',
                    color: '#f9fafb',
                  }}
                />
                <input
                  type="password"
                  placeholder="Mot de passe"
                  value={createForm.password}
                  onChange={(e) => handleCreateFormChange('password', e.target.value)}
                  required
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(148, 163, 184, 0.6)',
                    background: 'rgba(15, 23, 42, 0.8)',
                    color: '#f9fafb',
                  }}
                />
                <select
                  value={createForm.role}
                  onChange={(e) => handleCreateFormChange('role', e.target.value)}
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(148, 163, 184, 0.6)',
                    background: 'rgba(15, 23, 42, 0.8)',
                    color: '#f9fafb',
                  }}
                >
                  <option value="ATHLETE">ATHLETE</option>
                  <option value="COACH">COACH</option>
                  <option value="ADMIN">ADMIN</option>
                </select>

                {createForm.role === 'ATHLETE' && (
                  <select
                    value={createForm.coachId}
                    onChange={(e) => handleCreateFormChange('coachId', e.target.value)}
                    style={{
                      padding: '0.6rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid rgba(148, 163, 184, 0.6)',
                      background: 'rgba(15, 23, 42, 0.8)',
                      color: '#f9fafb',
                    }}
                  >
                    <option value="">Aucun coach</option>
                    {coaches.map((coach) => (
                      <option key={coach.id} value={coach.id}>
                        {coach.firstName} {coach.lastName} ({coach.role})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="submit"
                disabled={adminLoading}
                style={{
                  width: 'fit-content',
                  borderRadius: '999px',
                  border: '1px solid rgba(59, 130, 246, 0.5)',
                  background: 'rgba(59, 130, 246, 0.2)',
                  color: '#dbeafe',
                  padding: '0.45rem 1rem',
                  cursor: adminLoading ? 'not-allowed' : 'pointer',
                }}
              >
                {adminLoading ? 'Traitement...' : 'Créer utilisateur'}
              </button>
            </form>
          </div>

          <div className="motion-card" style={{ marginBottom: '1rem' }}>
            <h3>Attribution en lot coach → athlètes</h3>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
              <select
                value={bulkCoachId}
                onChange={(e) => setBulkCoachId(e.target.value)}
                style={{
                  minWidth: '260px',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid rgba(148, 163, 184, 0.6)',
                  background: 'rgba(15, 23, 42, 0.8)',
                  color: '#f9fafb',
                }}
              >
                <option value="">Désattribuer (aucun coach)</option>
                {coaches.map((coach) => (
                  <option key={coach.id} value={coach.id}>
                    {coach.firstName} {coach.lastName} ({coach.role})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBulkAssign}
                disabled={adminLoading}
                style={{
                  borderRadius: '999px',
                  border: '1px solid rgba(34, 197, 94, 0.5)',
                  background: 'rgba(34, 197, 94, 0.18)',
                  color: '#bbf7d0',
                  padding: '0.45rem 1rem',
                  cursor: adminLoading ? 'not-allowed' : 'pointer',
                }}
              >
                Appliquer aux athlètes sélectionnés
              </button>
            </div>
          </div>

          <div className="motion-card">
            <h3>Athlètes et coachs attribués</h3>
            <div style={{ display: 'grid', gap: '0.75rem', marginTop: '0.75rem' }}>
              {athletes.length === 0 ? (
                <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Aucun athlète enregistré.</p>
              ) : (
                athletes.map((athlete) => (
                  <div
                    key={athlete.id}
                    style={{
                      border: '1px solid rgba(30, 64, 175, 0.5)',
                      borderRadius: '10px',
                      padding: '0.65rem',
                      display: 'grid',
                      gap: '0.6rem',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e5e7eb' }}>
                      <input
                        type="checkbox"
                        checked={bulkAthleteIds.includes(athlete.id)}
                        onChange={() => handleBulkToggleAthlete(athlete.id)}
                      />
                      {athlete.firstName} {athlete.lastName} ({athlete.email})
                    </label>

                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <select
                        defaultValue={athlete.coachId || ''}
                        onChange={(e) => handleAssignSingle(athlete.id, e.target.value)}
                        style={{
                          minWidth: '260px',
                          padding: '0.5rem 0.65rem',
                          borderRadius: '8px',
                          border: '1px solid rgba(148, 163, 184, 0.6)',
                          background: 'rgba(15, 23, 42, 0.8)',
                          color: '#f9fafb',
                        }}
                      >
                        <option value="">Aucun coach</option>
                        {coaches.map((coach) => (
                          <option key={coach.id} value={coach.id}>
                            {coach.firstName} {coach.lastName} ({coach.role})
                          </option>
                        ))}
                      </select>
                      <span style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.85rem' }}>
                        Coach actuel:{' '}
                        {athlete.coach
                          ? `${athlete.coach.firstName} ${athlete.coach.lastName}`
                          : 'Aucun'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {adminMessage && (
              <p style={{ marginTop: '0.8rem', color: 'rgba(148, 163, 184, 0.95)', fontSize: '0.9rem' }}>
                {adminMessage}
              </p>
            )}
          </div>
        </>
      )}
    </Layout>
  );
};

export default ProfilePage;
