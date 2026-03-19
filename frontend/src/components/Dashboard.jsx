import SensorCard from './SensorCard';
import HeartRateChart from './HeartRateChart';
import {
  FaHeartbeat,
  FaThermometerHalf,
  FaWifi,
  FaLungs,
  FaRoute,
  FaTachometerAlt,
  FaMountain,
} from 'react-icons/fa';
import './Dashboard.css';

const toSafeNumber = (value, fallback = 0) => {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return fallback;
  }
  return Number(value);
};

const Dashboard = ({ sensorData, scopeLabel = '', connectionStatus = 'Connecte' }) => {
  const ecgLeadsOff = sensorData?.ecgLeadsOff === true || toSafeNumber(sensorData?.ecgLeadsOff, 0) === 1;
  const ecgValue = Math.floor(toSafeNumber(sensorData?.ecgValue, 0));
  const heartZone = Math.floor(toSafeNumber(sensorData?.heartZone, 0));
  const cardioScore = Math.floor(toSafeNumber(sensorData?.cardioScore, 0));
  const hrv = toSafeNumber(sensorData?.vfc, 0);
  const speed = toSafeNumber(sensorData?.speed, 0);
  const totalDistance = toSafeNumber(sensorData?.totalDistance, 0);
  const elevationGain = toSafeNumber(sensorData?.elevationGain, 0);

  const lat = sensorData?.latitude;
  const lon = sensorData?.longitude;
  const alt = sensorData?.altitude;

  const formattedDistanceKm = totalDistance > 0 ? (totalDistance / 1000).toFixed(2) : '0.00';
  const formattedElevation = elevationGain.toFixed(1);
  const formattedSpeed = speed.toFixed(1);
  const formattedLat = lat === null || lat === undefined ? '-' : Number(lat).toFixed(6);
  const formattedLon = lon === null || lon === undefined ? '-' : Number(lon).toFixed(6);
  const formattedAlt = alt === null || alt === undefined ? '-' : `${Number(alt).toFixed(1)} m`;

  const sensors = [
    {
      id: 'heartRate',
      title: 'Frequence cardiaque',
      value: Math.round(toSafeNumber(sensorData?.heartRate, 0)),
      unit: 'bpm',
      icon: FaHeartbeat,
      color: '#FF6B6B',
      status:
        toSafeNumber(sensorData?.heartRate, 0) > 100
          ? 'Eleve'
          : toSafeNumber(sensorData?.heartRate, 0) < 60
            ? 'Faible'
            : 'Normal',
    },
    {
      id: 'vfc',
      title: 'VFC (RMSSD)',
      value: Number(hrv.toFixed(1)),
      unit: 'ms',
      icon: FaHeartbeat,
      color: '#34D399',
      status:
        hrv <= 0
          ? 'Calcul en cours'
          : hrv < 20
            ? 'Faible'
            : hrv <= 80
              ? 'Stable'
              : 'Elevee',
    },
    {
      id: 'temperature',
      title: 'Temperature',
      value: Number(toSafeNumber(sensorData?.temperature, 0).toFixed(1)),
      unit: 'C',
      icon: FaThermometerHalf,
      color: '#4ECDC4',
      status: toSafeNumber(sensorData?.temperature, 0) > 37.5 ? 'Elevee' : 'Normale',
    },
    {
      id: 'ecg',
      title: 'Signal ECG',
      value: ecgValue,
      unit: '',
      icon: FaHeartbeat,
      color: '#60A5FA',
      status: ecgLeadsOff ? 'Electrodes off' : ecgValue > 0 ? 'Signal actif' : 'Aucun signal',
    },
    {
      id: 'oxygen',
      title: 'Saturation O2',
      value: Math.floor(toSafeNumber(sensorData?.spo2, 98)),
      unit: '%',
      icon: FaLungs,
      color: '#DDA0DD',
      status: 'Normal',
    },
    {
      id: 'speed',
      title: 'Vitesse GPS',
      value: Number(formattedSpeed),
      unit: 'km/h',
      icon: FaTachometerAlt,
      color: '#60A5FA',
      status: speed > 0.5 ? 'En mouvement' : 'A l arret',
    },
  ];

  return (
    <div className="dashboard">
      <motion.div
        className="dashboard-container"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
      >
        <header className="dashboard-header">
          <div className="header-content">
            <div>
              <motion.h1
                className="dashboard-title"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 }}
              >
                Tableau de performances
              </motion.h1>
              {scopeLabel && (
                <p style={{ color: 'rgba(148, 163, 184, 0.9)', marginTop: '0.2rem', fontSize: '0.85rem' }}>
                  {scopeLabel}
                </p>
              )}
            </div>

            <div className="header-status">
              <motion.div
                className="status-item"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.2 }}
              >
                <FaWifi className="status-icon" />
                <span>{connectionStatus}</span>
              </motion.div>
            </div>
          </div>
        </header>

        <div className="sensors-grid">
          {sensors.map((sensor, index) => (
            <motion.div
              key={sensor.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * index, duration: 0.4 }}
            >
              <SensorCard sensor={sensor} />
            </motion.div>
          ))}
        </div>

        <div className="charts-section">
          <motion.div
            className="chart-container"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 }}
          >
            <HeartRateChart data={sensorData} />
          </motion.div>

        </div>

        <div className="motion-sensors">

          <motion.div
            className="motion-card cardio-card"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.55 }}
          >
            <h3>Etat cardio</h3>
            <div className="cardio-metrics">
              <div className="cardio-item">
                <span className="cardio-label">Zone cardiaque</span>
                <span className="cardio-value">{heartZone}/5</span>
              </div>
              <div className="cardio-item">
                <span className="cardio-label">Score cardio</span>
                <span className="cardio-value">{cardioScore}</span>
              </div>
              <div className="cardio-item">
                <span className="cardio-label">Etat electrodes</span>
                <span className="cardio-value">{ecgLeadsOff ? 'Deconnectees' : 'Connectees'}</span>
              </div>
            </div>
          </motion.div>

          <motion.div
            className="motion-card"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.65 }}
          >
            <h3>Metr. GPS (NEO-6M)</h3>
            <div className="cardio-metrics">
              <div className="cardio-item">
                <span className="cardio-label">
                  <FaRoute style={{ marginRight: '0.35rem' }} />
                  Distance
                </span>
                <span className="cardio-value">{formattedDistanceKm} km</span>
              </div>
              <div className="cardio-item">
                <span className="cardio-label">
                  <FaMountain style={{ marginRight: '0.35rem' }} />
                  Denivele +
                </span>
                <span className="cardio-value">{formattedElevation} m</span>
              </div>
              <div className="cardio-item">
                <span className="cardio-label">Coordonnees</span>
                <span className="cardio-value">{formattedLat}, {formattedLon}</span>
              </div>
              <div className="cardio-item">
                <span className="cardio-label">Altitude</span>
                <span className="cardio-value">{formattedAlt}</span>
              </div>
            </div>
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
};

export default Dashboard;
