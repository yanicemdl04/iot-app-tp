const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

const FIRST_NAMES = [
  'Lucas',
  'Emma',
  'Noah',
  'Lea',
  'Hugo',
  'Ines',
  'Liam',
  'Nina',
  'Ethan',
  'Sara',
];

const LAST_NAMES = [
  'Martin',
  'Bernard',
  'Thomas',
  'Petit',
  'Robert',
  'Richard',
  'Durand',
  'Moreau',
  'Simon',
  'Laurent',
];

const ACTIVITY_TYPES = ['RUNNING', 'CYCLING', 'WALKING', 'SWIMMING', 'GYM', 'OTHER'];

const GOAL_METRICS = [
  {
    metric: 'HEART_RATE_BPM',
    direction: 'AT_MOST',
    minTarget: 120,
    maxTarget: 190,
  },
  {
    metric: 'HRV_RMSSD_MS',
    direction: 'AT_LEAST',
    minTarget: 20,
    maxTarget: 90,
  },
  {
    metric: 'BODY_TEMPERATURE_C',
    direction: 'AT_MOST',
    minTarget: 36.8,
    maxTarget: 39,
  },
  {
    metric: 'GPS_SPEED_KMH',
    direction: 'AT_LEAST',
    minTarget: 8,
    maxTarget: 24,
  },
  {
    metric: 'GPS_DISTANCE_M',
    direction: 'AT_LEAST',
    minTarget: 1500,
    maxTarget: 12000,
  },
  {
    metric: 'GPS_ELEVATION_GAIN_M',
    direction: 'AT_LEAST',
    minTarget: 50,
    maxTarget: 800,
  },
];

const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

const randomFloat = (min, max, decimals = 2) =>
  Number((Math.random() * (max - min) + min).toFixed(decimals));

const pick = (arr) => arr[randomInt(0, arr.length - 1)];

const randomDateInPastDays = (days) => {
  const now = Date.now();
  const back = randomInt(0, days * 24 * 60 * 60 * 1000);
  return new Date(now - back);
};

const startOfToday = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

async function createSessionDataForUser(userId) {
  const sessionsCount = randomInt(2, 4);
  let totalDistance = 0;
  let totalDuration = 0;
  let totalCalories = 0;
  let totalSteps = 0;
  let maxHeartRate = 0;
  let heartRateSamples = [];

  for (let s = 0; s < sessionsCount; s += 1) {
    const activityType = pick(ACTIVITY_TYPES);
    const duration = randomInt(20 * 60, 90 * 60);
    const startTime = randomDateInPastDays(14);
    const endTime = new Date(startTime.getTime() + duration * 1000);

    const session = await prisma.session.create({
      data: {
        userId,
        activityType,
        notes: `Session de test ${s + 1}`,
        startTime,
        endTime,
        duration,
      },
    });

    const points = randomInt(25, 60);
    const sensorRows = [];
    let sessionHeartRateMax = 0;

    for (let i = 0; i < points; i += 1) {
      const ratio = points === 1 ? 1 : i / (points - 1);
      const ts = new Date(startTime.getTime() + ratio * (endTime.getTime() - startTime.getTime()));
      const heartRate = randomFloat(85, 175, 1);
      const temperature = randomFloat(36.1, 38.4, 1);
      const spo2 = randomFloat(93, 100, 1);
      const latitude = randomFloat(48.85, 48.87, 6);
      const longitude = randomFloat(2.33, 2.37, 6);
      const altitude = randomFloat(32, 46, 1);
      const ecgValue = randomFloat(320, 690, 0);

      sessionHeartRateMax = Math.max(sessionHeartRateMax, heartRate);
      heartRateSamples.push(heartRate);

      sensorRows.push({
        sessionId: session.id,
        heartRate,
        temperature,
        spo2,
        latitude,
        longitude,
        altitude,
        ecgValue,
        timestamp: ts,
      });
    }

    await prisma.sensorData.createMany({
      data: sensorRows,
    });

    const distance = randomFloat(1800, 15000, 2);
    const calories = randomFloat(180, 980, 1);
    const averageSpeed = Number((distance / duration).toFixed(3));
    const avgHeartRate =
      heartRateSamples.length > 0
        ? heartRateSamples.reduce((sum, value) => sum + value, 0) / heartRateSamples.length
        : null;
    const steps = randomInt(1800, 16000);

    await prisma.activity.create({
      data: {
        userId,
        sessionId: session.id,
        activityType,
        name: `${activityType} test`,
        description: 'Activite generee automatiquement pour test',
        startTime,
        endTime,
        duration,
        distance,
        averageSpeed,
        maxSpeed: Number((averageSpeed * randomFloat(1.05, 1.35, 2)).toFixed(3)),
        averageHeartRate: avgHeartRate ? Number(avgHeartRate.toFixed(1)) : null,
        maxHeartRate: Number(sessionHeartRateMax.toFixed(1)),
        calories,
      },
    });

    totalDistance += distance;
    totalDuration += duration;
    totalCalories += calories;
    totalSteps += steps;
    maxHeartRate = Math.max(maxHeartRate, sessionHeartRateMax);
  }

  const averageHeartRate =
    heartRateSamples.length > 0
      ? Number((heartRateSamples.reduce((sum, value) => sum + value, 0) / heartRateSamples.length).toFixed(1))
      : null;

  return {
    sessionsCount,
    totalDistance: Number(totalDistance.toFixed(2)),
    totalDuration,
    totalCalories: Number(totalCalories.toFixed(1)),
    totalSteps,
    averageHeartRate,
    maxHeartRate: maxHeartRate > 0 ? Number(maxHeartRate.toFixed(1)) : null,
  };
}

async function createGoalsForUser(userId) {
  const goalsCount = randomInt(1, 2);
  for (let i = 0; i < goalsCount; i += 1) {
    const metricConfig = pick(GOAL_METRICS);
    const targetValue = randomFloat(metricConfig.minTarget, metricConfig.maxTarget, 1);
    const currentValue = randomFloat(0, targetValue * 0.8, 1);
    const targetDate = new Date(Date.now() + randomInt(7, 45) * 24 * 60 * 60 * 1000);

    await prisma.goal.create({
      data: {
        userId,
        title: `Objectif test #${i + 1}`,
        description: 'Objectif genere automatiquement',
        metric: metricConfig.metric,
        direction: metricConfig.direction,
        targetValue,
        currentValue,
        targetDate,
        status: pick(['PENDING', 'IN_PROGRESS']),
      },
    });
  }
}

async function createStatisticsForUser(userId, aggregates) {
  await prisma.statistics.create({
    data: {
      userId,
      period: 'daily',
      startDate: startOfToday(),
      endDate: new Date(),
      totalDistance: aggregates.totalDistance,
      totalDuration: aggregates.totalDuration,
      totalCalories: aggregates.totalCalories,
      totalSteps: aggregates.totalSteps,
      averageHeartRate: aggregates.averageHeartRate,
      maxHeartRate: aggregates.maxHeartRate,
      activitiesCount: aggregates.sessionsCount,
    },
  });
}

async function main() {
  const batchId = Date.now();
  const plainPassword = 'test12345';
  const hashedPassword = await bcrypt.hash(plainPassword, 10);

  console.log('Generation de donnees de test...');
  console.log(`Batch: ${batchId}`);

  const coachUser = await prisma.user.create({
    data: {
      email: `test.coach.${batchId}@brassard.io`,
      password: hashedPassword,
      firstName: pick(FIRST_NAMES),
      lastName: pick(LAST_NAMES),
      role: 'COACH',
      phoneNumber: `+2439${randomInt(10000000, 99999999)}`,
      dateOfBirth: new Date(randomInt(1980, 1998), randomInt(0, 11), randomInt(1, 28)),
    },
  });

  const users = [coachUser];

  for (let i = 0; i < 4; i += 1) {
    const athlete = await prisma.user.create({
      data: {
        email: `test.athlete${i + 1}.${batchId}@brassard.io`,
        password: hashedPassword,
        firstName: pick(FIRST_NAMES),
        lastName: pick(LAST_NAMES),
        role: 'ATHLETE',
        coachId: coachUser.id,
        phoneNumber: `+2438${randomInt(10000000, 99999999)}`,
        dateOfBirth: new Date(randomInt(1998, 2008), randomInt(0, 11), randomInt(1, 28)),
      },
    });
    users.push(athlete);
  }

  for (const user of users) {
    const aggregates = await createSessionDataForUser(user.id);
    await createGoalsForUser(user.id);
    await createStatisticsForUser(user.id, aggregates);
  }

  console.log('\nUtilisateurs ajoutes (5):');
  users.forEach((user) => {
    console.log(`- ${user.role}: ${user.email}`);
  });
  console.log(`\nMot de passe commun: ${plainPassword}`);
  console.log('Done.');
}

main()
  .catch((error) => {
    console.error('Erreur generation test data:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
