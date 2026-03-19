import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const ActivitiesPage = () => {
  const { user } = useAuth();
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [managedAthletes, setManagedAthletes] = useState([]);
  const [selectedAthleteId, setSelectedAthleteId] = useState('');
  const [selectedAthleteLabel, setSelectedAthleteLabel] = useState('');

  const isPrivileged = useMemo(() => user?.role === 'COACH' || user?.role === 'ADMIN', [user?.role]);

  useEffect(() => {
    let active = true;

    const loadData = async () => {
      setLoading(true);

      try {
        if (isPrivileged) {
          const athletesRes = await api.getManagedAthletes();
          if (active) {
            setManagedAthletes(athletesRes.data || []);
            setActivities([]);
          }
        } else {
          const res = await api.getActivities({ limit: 20 });
          if (active) {
            setActivities(res.data || []);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadData();

    return () => {
      active = false;
    };
  }, [isPrivileged]);

  useEffect(() => {
    let active = true;

    const loadAthleteActivities = async () => {
      if (!isPrivileged || !selectedAthleteId) {
        setActivities([]);
        setSelectedAthleteLabel('');
        return;
      }

      setLoading(true);
      try {
        const res = await api.getAthleteActivities(selectedAthleteId, { limit: 20 });
        if (active) {
          setActivities(res.data || []);
          const athlete = managedAthletes.find((item) => item.id === selectedAthleteId);
          setSelectedAthleteLabel(athlete ? `${athlete.firstName} ${athlete.lastName}` : '');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAthleteActivities();

    return () => {
      active = false;
    };
  }, [isPrivileged, managedAthletes, selectedAthleteId]);

  return (
    <Layout>
      <div className="motion-card" style={{ marginBottom: '1.5rem' }}>
        <h3>{isPrivileged ? 'Activites des athletes geres' : 'Historique de mes activites'}</h3>
        <p style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.9rem' }}>
          {isPrivileged
            ? 'Selectionnez un athlete attribue pour consulter ses activites.'
            : 'Liste de vos dernieres seances enregistrees par le brassard.'}
        </p>

        {isPrivileged && managedAthletes.length > 0 && (
          <select
            value={selectedAthleteId}
            onChange={(event) => setSelectedAthleteId(event.target.value)}
            style={{
              marginTop: '0.75rem',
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

      <div className="motion-card">
        {loading ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Chargement des activites...</p>
        ) : isPrivileged && managedAthletes.length === 0 ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Aucun athlete ne vous est attribue.</p>
        ) : isPrivileged && !selectedAthleteId ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>
            Selectionnez un athlete pour afficher ses activites.
          </p>
        ) : activities.length === 0 ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>
            {isPrivileged
              ? `Aucune activite enregistree pour ${selectedAthleteLabel || 'cet athlete'}.`
              : 'Aucune activite enregistree pour le moment.'}
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'rgba(148, 163, 184, 0.9)' }}>
                  <th style={{ padding: '0.5rem 0.75rem' }}>Date</th>
                  <th style={{ padding: '0.5rem 0.75rem' }}>Type</th>
                  <th style={{ padding: '0.5rem 0.75rem' }}>Nom</th>
                  <th style={{ padding: '0.5rem 0.75rem' }}>Duree</th>
                  <th style={{ padding: '0.5rem 0.75rem' }}>Distance</th>
                  <th style={{ padding: '0.5rem 0.75rem' }}>Calories</th>
                </tr>
              </thead>
              <tbody>
                {activities.map((act) => (
                  <tr key={act.id} style={{ borderTop: '1px solid rgba(30, 64, 175, 0.5)' }}>
                    <td style={{ padding: '0.5rem 0.75rem', color: '#e5e7eb' }}>
                      {new Date(act.startTime).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem', color: 'rgba(148, 163, 184, 0.9)' }}>
                      {act.activityType}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem', color: '#f9fafb' }}>{act.name}</td>
                    <td style={{ padding: '0.5rem 0.75rem', color: '#e5e7eb' }}>
                      {act.duration ? `${Math.round(act.duration / 60)} min` : '-'}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem', color: '#e5e7eb' }}>
                      {act.distance ? `${(act.distance / 1000).toFixed(2)} km` : '-'}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem', color: '#e5e7eb' }}>
                      {act.calories ? `${Math.round(act.calories)} kcal` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
};

export default ActivitiesPage;
