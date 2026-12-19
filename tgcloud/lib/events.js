export function matchesSchedule(event, dateStr, isoDow) {
  if (event.schedule_type === 'once') return event.once_date === dateStr;
  if (event.schedule_type === 'daily') return true;
  if (event.schedule_type === 'weekdays') return isoDow >= 1 && isoDow <= 5;
  if (event.schedule_type === 'weekends') return isoDow >= 6 && isoDow <= 7;
  if (event.schedule_type === 'weekly') {
    try {
      const days = JSON.parse(event.schedule_days || '[]');
      return days.includes(isoDow);
    } catch (e) {
      return false;
    }
  }
  return false;
}

export function dayLabel(isoDow) {
  return { 1: 'Пн', 2: 'Вт', 3: 'Ср', 4: 'Чт', 5: 'Пт', 6: 'Сб', 7: 'Вс' }[isoDow] || '';
}