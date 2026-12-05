import { DEFAULT_SETTINGS, type CallRecord, type Household, type Memory, type Person } from '../types';

/** Fake people only. No real personal data ships with the app. */
export const DEMO_HOUSEHOLD_ID = 'DEMO-0000';

export function demoSeed(): { household: Household; people: Person[]; memories: Memory[]; calls: CallRecord[] } {
  const h = DEMO_HOUSEHOLD_ID;
  const household: Household = {
    id: h,
    elderName: 'Raj',
    settings: { ...DEFAULT_SETTINGS, elderConsent: true },
  };
  const people: Person[] = [
    {
      id: 'demo-priya',
      householdId: h,
      name: 'Priya',
      relation: 'your daughter',
      phone: '+60 12-000 0001',
      about: 'Lives in Penang with her husband Kumar. Works as a nurse.',
      talkingPoints: [
        'Her trip to Cameron Highlands last weekend',
        'Your grandson Arjun finished his exams',
        'She is visiting you on Sunday',
      ],
      color: '#0E5A55',
      sort: 0,
    },
    {
      id: 'demo-arjun',
      householdId: h,
      name: 'Arjun',
      relation: 'your grandson',
      phone: '+60 12-000 0002',
      about: "Priya's son. 17 years old. Plays badminton.",
      talkingPoints: ['He just finished his SPM exams', 'His badminton tournament next month'],
      color: '#7A4B12',
      sort: 1,
    },
    {
      id: 'demo-ravi',
      householdId: h,
      name: 'Ravi',
      relation: 'your son',
      phone: '+60 12-000 0003',
      about: 'Lives in Kuala Lumpur. Engineer. Has a dog called Milo.',
      talkingPoints: ['His dog Milo', 'The new house he is moving to'],
      color: '#3D4E8A',
      sort: 2,
    },
    {
      id: 'demo-tan',
      householdId: h,
      name: 'Mrs Tan',
      relation: 'your neighbour',
      phone: '+60 12-000 0004',
      about: 'Lives next door. Brings you kuih on Fridays.',
      talkingPoints: ['Her garden and the chilli plants', 'The kuih she brought on Friday'],
      color: '#8A3D5C',
      sort: 3,
    },
    {
      id: 'demo-lim',
      householdId: h,
      name: 'Dr Lim',
      relation: 'your doctor',
      phone: '+60 12-000 0005',
      about: 'Your doctor at the klinik. You see him every month.',
      talkingPoints: ['How you are sleeping', 'Your next check-up on the 15th'],
      color: '#4E5A2E',
      sort: 4,
    },
  ];
  const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
  const memories: Memory[] = [
    {
      id: 'demo-m1',
      householdId: h,
      personId: 'demo-priya',
      text: 'Priya told you she was going to Cameron Highlands for the weekend with Kumar.',
      createdAt: ago(6),
    },
    {
      id: 'demo-m2',
      householdId: h,
      personId: 'demo-arjun',
      text: 'Arjun said his last SPM paper was Chemistry and he felt it went well.',
      createdAt: ago(3),
    },
  ];
  const calls: CallRecord[] = [
    {
      id: 'demo-c1',
      householdId: h,
      personId: 'demo-priya',
      direction: 'incoming',
      kind: 'video',
      startedAt: ago(6),
      endedAt: ago(6),
      answered: true,
      transcript: [],
      summary: 'Priya said she is going to Cameron Highlands with Kumar this weekend.',
      helps: 1,
    },
    {
      id: 'demo-c2',
      householdId: h,
      personId: 'demo-arjun',
      direction: 'outgoing',
      kind: 'voice',
      startedAt: ago(3),
      endedAt: ago(3),
      answered: true,
      transcript: [],
      summary: 'Arjun finished his last SPM paper (Chemistry) and felt it went well.',
      helps: 0,
    },
  ];
  return { household, people, memories, calls };
}

/** Scripted lines the demo caller says, with pauses where Mira may need to help. */
export interface DemoLine {
  who: 'caller' | 'elder';
  text: string;
  /** Pause after this line, in ms. A long pause after a question is where Mira steps in. */
  pause: number;
  /** Mira helps after this line (simulates the elder getting stuck). */
  stuck?: boolean;
}

export const DEMO_SCRIPT: DemoLine[] = [
  { who: 'caller', text: 'Hi Appa! It is me, Priya. How are you today?', pause: 1200 },
  { who: 'elder', text: "Oh, hello! I'm fine, I'm fine.", pause: 900 },
  { who: 'caller', text: 'Did you hear the good news about Arjun?', pause: 600, stuck: true },
  { who: 'elder', text: 'Arjun finished his exams! Very good, very good.', pause: 900 },
  { who: 'caller', text: 'Yes! He was so happy. And remember where I went last weekend?', pause: 600, stuck: true },
  { who: 'elder', text: 'Cameron Highlands, with Kumar. Was it cold?', pause: 900 },
  { who: 'caller', text: 'So cold! I bought you strawberries. I will bring them on Sunday.', pause: 1200 },
  { who: 'elder', text: 'Sunday. I will wait for you.', pause: 900 },
  { who: 'caller', text: 'Okay Appa, take care. Love you. Bye bye!', pause: 800 },
];
