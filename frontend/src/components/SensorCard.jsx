import './SensorCard.css'

const SensorCard = ({ sensor }) => {
  const Icon = sensor.icon

  return (
    <div
      className="sensor-card"
      style={{ '--card-color': sensor.color }}
    >
      <div className="card-background"></div>
      <div className="card-content">
        <div className="card-header">
          <div className="icon-wrapper">
            <Icon className="sensor-icon" />
          </div>
          <span className="card-status">{sensor.status}</span>
        </div>

        <div className="card-body">
          <div className="value-container">
            <span className="sensor-value">{sensor.value}</span>
            <span className="sensor-unit">{sensor.unit}</span>
          </div>
        </div>

        <div className="card-footer">
          <span className="card-title">{sensor.title}</span>
        </div>
      </div>
    </div>
  )
}

export default SensorCard
