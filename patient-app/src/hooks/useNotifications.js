import { LocalNotifications } from '@capacitor/local-notifications';

const CHANNEL_ONTIME = 'med_ontime_v2';
const CHANNEL_EARLY  = 'med_early_v2';

export async function createChannels() {
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ONTIME,
      name: 'ถึงเวลากินยา',
      description: 'แจ้งเตือนเมื่อถึงเวลากินยา',
      importance: 5,
      visibility: 1,
      vibration: true,
      sound: 'default',
      lights: true,
      lightColor: '#1AABF0',
    });

    await LocalNotifications.createChannel({
      id: CHANNEL_EARLY,
      name: 'ใกล้ถึงเวลากินยา',
      description: 'แจ้งเตือนก่อนถึงเวลากินยา 30 นาที',
      importance: 4,
      visibility: 1,
      vibration: true,
      sound: 'default',
    });

    console.log('✅ Notification channels created');
  } catch (err) {
    console.error('❌ createChannels error:', err);
  }
}

export async function requestPermission() {
  try {
    const permission = await LocalNotifications.requestPermissions();
    console.log('🔔 Permission result:', permission);
    return permission.display === 'granted';
  } catch (err) {
    console.error('❌ requestPermission error:', err);
    return false;
  }
}

export async function cancelAllNotifications() {
  try {
    const pending = await LocalNotifications.getPending();
    console.log('🗑 Pending notifications to cancel:', pending.notifications.length);
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications });
    }
    console.log('✅ All notifications cancelled');
  } catch (err) {
    console.error('❌ cancelAllNotifications error:', err);
  }
}

export async function scheduleMedNotifications(meds) {
  try {
    await createChannels();

    // ยกเลิก notification เก่าทั้งหมดก่อน
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications });
    }

    const notifications = [];
    let id = 100; // เริ่มจาก 100 เพื่อหลีกเลี่ยงชนกับ id อื่น

    const slots = [
      { key: 'เช้า',     hour: 8,  minute: 0 },
      { key: 'เที่ยง',  hour: 12, minute: 0 },
      { key: 'เย็น',    hour: 16, minute: 0 },
      { key: 'ก่อนนอน', hour: 20, minute: 0 },
    ];

    slots.forEach(slot => {
      // รองรับทั้ง field route และ usageTime
      const medsInSlot = meds.filter(med => {
        const timeStr = med.route || med.usageTime || med.timing || '';
        return timeStr.includes(slot.key);
      });

      if (medsInSlot.length === 0) return;

      const medNames = medsInSlot
        .map(med => med.medicineName || med.medCode)
        .join(', ');

      console.log(`📋 Slot "${slot.key}": ${medNames}`);

      // ── ก่อน 30 นาที ──
      const earlyTotalMin = slot.hour * 60 + slot.minute - 30;
      const earlyAt = new Date();
      earlyAt.setHours(Math.floor(earlyTotalMin / 60), earlyTotalMin % 60, 0, 0);
      // ถ้าเวลานี้ผ่านไปแล้ววันนี้ → เลื่อนเป็นพรุ่งนี้
      if (earlyAt.getTime() <= Date.now()) earlyAt.setDate(earlyAt.getDate() + 1);

      notifications.push({
        id: id++,
        channelId: CHANNEL_EARLY,
        title: `อีก 30 นาที — ช่วง${slot.key}`,
        body: medNames,
        schedule: {
          at: earlyAt,
          every: 'day',   // repeat ทุกวัน (ไม่ใช้ repeats: true ร่วมกัน)
        },
        // ไม่ระบุ smallIcon → ใช้ default icon ของแอป
        sound: 'default',
        actionTypeId: '',
        extra: null,
      });

      // ── ตรงเวลา ──
      const onTimeAt = new Date();
      onTimeAt.setHours(slot.hour, slot.minute, 0, 0);
      if (onTimeAt.getTime() <= Date.now()) onTimeAt.setDate(onTimeAt.getDate() + 1);

      notifications.push({
        id: id++,
        channelId: CHANNEL_ONTIME,
        title: `ถึงเวลากินยาแล้ว — ช่วง${slot.key}`,
        body: medNames,
        schedule: {
          at: onTimeAt,
          every: 'day',
        },
        sound: 'default',
        actionTypeId: '',
        extra: null,
      });
    });

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
      console.log('✅ Scheduled', notifications.length, 'notifications:', notifications.map(n => ({
        id: n.id, title: n.title, at: n.schedule.at
      })));
    } else {
      console.warn('⚠️ No notifications to schedule — ตรวจสอบว่า meds มี field route/usageTime ถูกต้อง');
      console.log('📦 meds sample:', meds.slice(0, 2));
    }
  } catch (err) {
    console.error('❌ Notification error:', err);
  }
}