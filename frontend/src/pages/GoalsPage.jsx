import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const GOAL_METRIC_OPTIONS = [
  {
    value: 'GPS_DISTANCE_M',
    label: 'Distance GPS totale',
    unit: 'm',
    defaultDirection: 'AT_LEAST',
    helper: 'Cible ideale pour suivi de distance parcourue.',
  },
  {
    value: 'GPS_ELEVATION_GAIN_M',
    label: 'Denivele positif GPS',
    unit: 'm',
    defaultDirection: 'AT_LEAST',
    helper: 'Objectif de denivele positif cumule.',
  },
  {
    value: 'GPS_SPEED_KMH',
    label: 'Vitesse GPS',
    unit: 'km/h',
    defaultDirection: 'AT_LEAST',
    helper: 'Vitesse cible a atteindre.',
  },
  {
    value: 'HEART_RATE_BPM',
    label: 'Frequence cardiaque (BPM)',
    unit: 'bpm',
    defaultDirection: 'AT_MOST',
    helper: 'Limiter ou encadrer la frequence cardiaque.',
  },
  {
    value: 'HRV_RMSSD_MS',
    label: 'VFC (RMSSD)',
    unit: 'ms',
    defaultDirection: 'AT_LEAST',
    helper: 'Ameliorer la variabilite cardiaque.',
  },
  {
    value: 'BODY_TEMPERATURE_C',
    label: 'Temperature corporelle',
    unit: 'C',
    defaultDirection: 'AT_MOST',
    helper: 'Rester sous un seuil de temperature.',
  },
];

const DIRECTION_OPTIONS = [
  {
    value: 'AT_LEAST',
    label: 'Atteindre au moins',
  },
  {
    value: 'AT_MOST',
    label: 'Rester au plus',
  },
];

const metricByValue = GOAL_METRIC_OPTIONS.reduce((acc, item) => {
  acc[item.value] = item;
  return acc;
}, {});

const initialFormState = () => ({
  title: '',
  description: '',
  metric: 'GPS_DISTANCE_M',
  direction: metricByValue.GPS_DISTANCE_M.defaultDirection,
  targetValue: '',
  targetDate: '',
});

const getGoalUnit = (goal) => goal.unit || metricByValue[goal.metric]?.unit || '';
const getGoalMetricLabel = (goal) => metricByValue[goal.metric]?.label || goal.metric;
const getDirectionLabel = (direction) => DIRECTION_OPTIONS.find((item) => item.value === direction)?.label || direction;

const GoalsPage = () => {
  const { user } = useAuth();
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [managedAthletes, setManagedAthletes] = useState([]);
  const [selectedAthleteId, setSelectedAthleteId] = useState('');
  const [assignMode, setAssignMode] = useState('single');
  const [formData, setFormData] = useState(initialFormState);
  const [feedback, setFeedback] = useState('');

  const isPrivileged = useMemo(() => user?.role === 'COACH' || user?.role === 'ADMIN', [user?.role]);

  const fetchOwnGoals = async () => {
    const res = await api.getGoals();
    setGoals(res.data || []);
  };

  const fetchManagedAthletes = async () => {
    const res = await api.getManagedAthletes();
    setManagedAthletes(res.data || []);
  };

  const fetchSelectedAthleteGoals = async (athleteId) => {
    if (!athleteId) {
      setGoals([]);
      return;
    }

    const res = await api.getAthleteGoals(athleteId);
    setGoals(res.data || []);
  };

  useEffect(() => {
    let active = true;

    const loadData = async () => {
      setLoading(true);
      setFeedback('');
      try {
        if (isPrivileged) {
          await fetchManagedAthletes();
          if (active) setGoals([]);
        } else {
          await fetchOwnGoals();
        }
      } catch {
        if (active) setFeedback('Impossible de charger les objectifs.');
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

    const loadAthleteGoals = async () => {
      if (!isPrivileged || !selectedAthleteId) {
        setGoals([]);
        return;
      }

      setLoading(true);
      try {
        await fetchSelectedAthleteGoals(selectedAthleteId);
      } catch {
        if (active) setFeedback('Impossible de charger les objectifs de cet athlete.');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAthleteGoals();

    return () => {
      active = false;
    };
  }, [isPrivileged, selectedAthleteId]);

  const handleFormChange = (field, value) => {
    if (field === 'metric') {
      const option = metricByValue[value];
      setFormData((prev) => ({
        ...prev,
        metric: value,
        direction: option?.defaultDirection || prev.direction,
      }));
      return;
    }

    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleCreateGoal = async (event) => {
    event.preventDefault();
    setFeedback('');

    if (isPrivileged && assignMode === 'single' && !selectedAthleteId) {
      setFeedback('Selectionnez d abord un athlete.');
      return;
    }

    const payload = {
      title: formData.title.trim(),
      description: formData.description.trim() || null,
      metric: formData.metric,
      direction: formData.direction,
      targetValue: Number(formData.targetValue),
      targetDate: formData.targetDate,
    };

    if (!payload.title || !payload.targetDate || !Number.isFinite(payload.targetValue) || payload.targetValue <= 0) {
      setFeedback('Remplissez correctement les champs obligatoires.');
      return;
    }

    setSubmitting(true);
    try {
      if (!isPrivileged) {
        await api.createGoal(payload);
        await fetchOwnGoals();
        setFeedback('Objectif cree avec succes.');
      } else if (assignMode === 'all') {
        await api.createGoalForAllManagedAthletes(payload);
        setFeedback('Objectif applique a tous les athletes geres.');
      } else {
        await api.createGoalForAthlete(selectedAthleteId, payload);
        await fetchSelectedAthleteGoals(selectedAthleteId);
        setFeedback('Objectif cree pour l athlete selectionne.');
      }

      setFormData(initialFormState());
    } catch (error) {
      setFeedback(error?.message || 'Echec de creation de l objectif.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteGoal = async (goalId) => {
    setFeedback('');
    try {
      if (isPrivileged && selectedAthleteId) {
        await api.deleteManagedAthleteGoal(selectedAthleteId, goalId);
        await fetchSelectedAthleteGoals(selectedAthleteId);
      } else {
        await api.deleteGoal(goalId);
        await fetchOwnGoals();
      }
      setFeedback('Objectif supprime avec succes.');
    } catch (error) {
      setFeedback(error?.message || 'Impossible de supprimer cet objectif.');
    }
  };

  const selectedMetric = metricByValue[formData.metric] || GOAL_METRIC_OPTIONS[0];

  return (
    <Layout>
      <div className="motion-card" style={{ marginBottom: '1.5rem' }}>
        <h3>{isPrivileged ? 'Objectifs des athletes geres' : 'Mes objectifs capteurs'}</h3>
        <p style={{ color: 'rgba(148, 163, 184, 0.9)', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
          {isPrivileged
            ? 'Selectionnez un athlete pour consulter ses objectifs, puis attribuez un objectif individuel ou global.'
            : 'Suivez vos objectifs lies aux metriques AD8232, DS18B20 et NEO-6M.'}
        </p>

        {isPrivileged && managedAthletes.length > 0 && (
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

      <div className="motion-card" style={{ marginBottom: '1.5rem' }}>
        <h3>{isPrivileged ? 'Definir un objectif athlete' : 'Definir un objectif personnel'}</h3>

        {isPrivileged && (
          <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.9rem', flexWrap: 'wrap' }}>
            <label style={{ color: '#e5e7eb', fontSize: '0.9rem' }}>
              <input
                type="radio"
                name="assignMode"
                value="single"
                checked={assignMode === 'single'}
                onChange={(event) => setAssignMode(event.target.value)}
                style={{ marginRight: '0.4rem' }}
              />
              Athlete selectionne
            </label>
            <label style={{ color: '#e5e7eb', fontSize: '0.9rem' }}>
              <input
                type="radio"
                name="assignMode"
                value="all"
                checked={assignMode === 'all'}
                onChange={(event) => setAssignMode(event.target.value)}
                style={{ marginRight: '0.4rem' }}
              />
              Tous mes athletes
            </label>
          </div>
        )}

        <form onSubmit={handleCreateGoal} style={{ display: 'grid', gap: '0.75rem' }}>
          <input
            type="text"
            placeholder="Titre de l objectif"
            value={formData.title}
            onChange={(event) => handleFormChange('title', event.target.value)}
            required
            style={{
              borderRadius: '8px',
              border: '1px solid rgba(148, 163, 184, 0.4)',
              background: 'rgba(15, 23, 42, 0.8)',
              color: '#f9fafb',
              padding: '0.6rem 0.75rem',
            }}
          />

          <textarea
            placeholder="Description (optionnel)"
            value={formData.description}
            onChange={(event) => handleFormChange('description', event.target.value)}
            rows={3}
            style={{
              borderRadius: '8px',
              border: '1px solid rgba(148, 163, 184, 0.4)',
              background: 'rgba(15, 23, 42, 0.8)',
              color: '#f9fafb',
              padding: '0.6rem 0.75rem',
            }}
          />

          <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            <select
              value={formData.metric}
              onChange={(event) => handleFormChange('metric', event.target.value)}
              style={{
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.4)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
                padding: '0.6rem 0.75rem',
              }}
            >
              {GOAL_METRIC_OPTIONS.map((metric) => (
                <option key={metric.value} value={metric.value}>
                  {metric.label}
                </option>
              ))}
            </select>

            <select
              value={formData.direction}
              onChange={(event) => handleFormChange('direction', event.target.value)}
              style={{
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.4)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
                padding: '0.6rem 0.75rem',
              }}
            >
              {DIRECTION_OPTIONS.map((direction) => (
                <option key={direction.value} value={direction.value}>
                  {direction.label}
                </option>
              ))}
            </select>

            <input
              type="number"
              min="0"
              step="0.1"
              placeholder={`Valeur cible (${selectedMetric.unit})`}
              value={formData.targetValue}
              onChange={(event) => handleFormChange('targetValue', event.target.value)}
              required
              style={{
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.4)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
                padding: '0.6rem 0.75rem',
              }}
            />

            <input
              type="date"
              value={formData.targetDate}
              onChange={(event) => handleFormChange('targetDate', event.target.value)}
              required
              style={{
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.4)',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#f9fafb',
                padding: '0.6rem 0.75rem',
              }}
            />
          </div>

          <p style={{ margin: 0, fontSize: '0.85rem', color: 'rgba(148, 163, 184, 0.9)' }}>
            {selectedMetric.helper}
          </p>

          <button
            type="submit"
            disabled={submitting}
            style={{
              width: 'fit-content',
              borderRadius: '999px',
              border: '1px solid rgba(59, 130, 246, 0.5)',
              background: 'rgba(59, 130, 246, 0.2)',
              color: '#dbeafe',
              padding: '0.45rem 1rem',
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? 'Creation...' : 'Creer objectif'}
          </button>
        </form>

        {feedback && (
          <p style={{ color: 'rgba(148, 163, 184, 0.95)', marginTop: '0.8rem', fontSize: '0.9rem' }}>{feedback}</p>
        )}
      </div>

      <div className="motion-card">
        <h3 style={{ marginBottom: '0.75rem' }}>
          {isPrivileged ? 'Objectifs de l athlete selectionne' : 'Mes objectifs'}
        </h3>

        {loading ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Chargement des objectifs...</p>
        ) : isPrivileged && managedAthletes.length === 0 ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>Aucun athlete ne vous est attribue.</p>
        ) : isPrivileged && !selectedAthleteId ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>
            Selectionnez un athlete pour consulter ses objectifs.
          </p>
        ) : goals.length === 0 ? (
          <p style={{ color: 'rgba(148, 163, 184, 0.9)' }}>
            Aucun objectif defini pour le moment.
          </p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {goals.map((goal) => {
              const progress = Number.isFinite(goal.progress)
                ? Math.max(0, Math.min(100, Number(goal.progress)))
                : Math.min(100, goal.targetValue > 0 ? (goal.currentValue / goal.targetValue) * 100 : 0);

              const metricLabel = getGoalMetricLabel(goal);
              const goalUnit = getGoalUnit(goal);

              return (
                <li
                  key={goal.id}
                  style={{
                    padding: '0.75rem 0.5rem',
                    borderBottom: '1px solid rgba(30, 64, 175, 0.5)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem', gap: '0.75rem' }}>
                    <span style={{ color: '#e5e7eb', fontWeight: 500 }}>{goal.title}</span>
                    <span style={{ fontSize: '0.8rem', color: 'rgba(148, 163, 184, 0.9)' }}>
                      {goal.status === 'COMPLETED'
                        ? 'Atteint'
                        : goal.status === 'IN_PROGRESS'
                          ? 'En cours'
                          : 'En attente'}
                    </span>
                  </div>

                  <p style={{ fontSize: '0.85rem', color: 'rgba(148, 163, 184, 0.9)', marginBottom: '0.3rem' }}>
                    {metricLabel} ({getDirectionLabel(goal.direction)})
                  </p>

                  <p style={{ fontSize: '0.85rem', color: 'rgba(148, 163, 184, 0.9)', marginBottom: '0.4rem' }}>
                    {goal.description || 'Aucune description fournie.'}
                  </p>

                  <div
                    style={{
                      width: '100%',
                      height: '6px',
                      borderRadius: '999px',
                      background: 'rgba(15, 23, 42, 0.9)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${progress}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #22c55e, #3b82f6)',
                      }}
                    />
                  </div>

                  <div style={{ marginTop: '0.25rem', fontSize: '0.8rem', color: 'rgba(148, 163, 184, 0.9)' }}>
                    {Math.round(goal.currentValue)} / {Math.round(goal.targetValue)} {goalUnit}
                  </div>

                  <div style={{ marginTop: '0.6rem' }}>
                    <button
                      type="button"
                      onClick={() => handleDeleteGoal(goal.id)}
                      style={{
                        borderRadius: '999px',
                        border: '1px solid rgba(248, 113, 113, 0.4)',
                        background: 'rgba(248, 113, 113, 0.15)',
                        color: '#fecaca',
                        padding: '0.3rem 0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      Supprimer
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Layout>
  );
};

export default GoalsPage;
