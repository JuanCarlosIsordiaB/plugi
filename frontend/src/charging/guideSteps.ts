import contactDriverStill from '../../assets/charging-guide/contact-driver-still.png';
import contactDriver from '../../assets/charging-guide/contact-driver.webp';
import findChargerStill from '../../assets/charging-guide/find-charger-still.png';
import findCharger from '../../assets/charging-guide/find-charger.webp';
import reportStatusStill from '../../assets/charging-guide/report-status-still.png';
import reportStatus from '../../assets/charging-guide/report-status.webp';
import setTimerStill from '../../assets/charging-guide/set-timer-still.png';
import setTimer from '../../assets/charging-guide/set-timer.webp';
import type { Message } from '../i18n/language';

type GuideStep = {
  title: Message;
  description: Message;
  webDescription?: Message;
  tip?: Message;
  animation: number;
  still: number;
};

export const guideSteps: readonly GuideStep[] = [
  {
    title: 'Find an available charger',
    description: 'Check the map before heading out. Open a station to see which chargers are available.',
    animation: findCharger,
    still: findChargerStill,
  },
  {
    title: "Report the charger's status",
    description: 'When you arrive, report whether the charger is available, occupied, or out of service.',
    animation: reportStatus,
    still: reportStatusStill,
  },
  {
    title: 'Set a charging timer',
    description: 'When you report a charger as occupied, enter how long you expect to charge so other drivers know when it may be free.',
    animation: setTimer,
    still: setTimerStill,
  },
  {
    title: 'Ask when the charger will be free',
    description: 'Sign in to Plugi on the web and open Messages. Enter the vehicle’s Mexican plate or VIN to ask when the driver will finish charging. The vehicle must be registered for charging messages in Plugi.',
    webDescription: 'Sign in and choose Contact a driver in Messages. Enter the vehicle’s Mexican plate or VIN to ask when the driver will finish charging. The vehicle must be registered for charging messages in Plugi.',
    tip: 'If your device can scan text, you can use it to enter the plate or VIN.',
    animation: contactDriver,
    still: contactDriverStill,
  },
];
