import { DEFAULT_SETTINGS, type CallRecord, type Household, type Memory, type Person } from '../types';

/**
 * The demo is Ram calling his grandfather, Ajju, with their agreement. Ram
 * studies in Malaysia and Ajju lives in Mumbai. The other people on Ajju's
 * phone are placeholders. Photos are initials only.
 */
export const DEMO_HOUSEHOLD_ID = 'DEMO-0000';
/** Bump when the demo people change, so browsers that stored an older demo get the new one. */
export const DEMO_VERSION = 3;
/** The family member the family-side demo is signed in as. */
export const DEMO_CALLER_ID = 'demo-ram';

export function demoSeed(): { household: Household; people: Person[]; memories: Memory[]; calls: CallRecord[] } {
  const h = DEMO_HOUSEHOLD_ID;
  const household: Household = {
    id: h,
    elderName: 'Ajju',
    settings: { ...DEFAULT_SETTINGS, elderConsent: true },
  };
  const people: Person[] = [
    {
      id: 'demo-ram',
      householdId: h,
      name: 'Ram',
      relation: 'your grandson',
      phone: '+60 12-000 0001',
      about: 'Studies at university in Malaysia. Finishes next year.',
      talkingPoints: [
        'His exams have just finished',
        'Ram studies in Malaysia and finishes university next year',
        'Ask him what he ate today',
      ],
      color: '#0E5A55',
      sort: 0,
    },
    {
      id: 'demo-asha',
      householdId: h,
      name: 'Asha',
      relation: 'your daughter',
      phone: '+91 98000 00002',
      about: 'Lives in Pune. Visits you most weekends.',
      talkingPoints: ['Her visit this weekend', 'The garden at her new flat'],
      color: '#7A4B12',
      sort: 1,
    },
    {
      id: 'demo-joshi',
      householdId: h,
      name: 'Mr Joshi',
      relation: 'your neighbour',
      phone: '+91 98000 00003',
      about: 'Lives next door. You walk together in the evening.',
      talkingPoints: ['Your evening walk', 'The cricket match on TV'],
      color: '#3D4E8A',
      sort: 2,
    },
    {
      id: 'demo-mehta',
      householdId: h,
      name: 'Dr Mehta',
      relation: 'your doctor',
      phone: '+91 98000 00004',
      about: 'Your doctor at the clinic. You see her every month.',
      talkingPoints: ['How you are sleeping', 'Your next check-up on the 15th'],
      color: '#8A3D5C',
      sort: 3,
    },
  ];
  const ago = (days: number, minutes = 0) => new Date(Date.now() - days * 86400000 + minutes * 60000).toISOString();
  const memories: Memory[] = [
    {
      id: 'demo-m1',
      householdId: h,
      personId: 'demo-ram',
      text: 'Ram told you his exams were starting.',
      createdAt: ago(5),
    },
    {
      id: 'demo-m2',
      householdId: h,
      personId: 'demo-asha',
      text: 'Asha said she would bring your favourite sweets on Saturday.',
      createdAt: ago(2),
    },
  ];
  const calls: CallRecord[] = [
    {
      id: 'demo-c1',
      householdId: h,
      personId: 'demo-ram',
      direction: 'incoming',
      kind: 'video',
      startedAt: ago(5),
      endedAt: ago(5, 6),
      answered: true,
      transcript: [],
      summary: 'Ram called from Malaysia. His exams start this week, and Ajju wished him luck.',
      helps: 1,
    },
    {
      id: 'demo-c2',
      householdId: h,
      personId: 'demo-asha',
      direction: 'outgoing',
      kind: 'voice',
      startedAt: ago(2),
      endedAt: ago(2, 4),
      answered: true,
      transcript: [],
      summary: 'Asha is visiting on Saturday and bringing sweets.',
      helps: 0,
    },
  ];
  return { household, people, memories, calls };
}

/** Scripted lines for the demo call, with the moment where Ajju gets stuck. */
export interface DemoLine {
  who: 'caller' | 'elder';
  text: string;
  /** Pause after this line, in ms. */
  pause: number;
  /** Mira helps after this line (the elder is reaching for something). */
  stuck?: boolean;
}

export const DEMO_SCRIPT: DemoLine[] = [
  { who: 'caller', text: "Hi Ajju! It's Ram. Did you have your tea?", pause: 900 },
  { who: 'elder', text: 'Yes, yes, just now. How are your exams?', pause: 800 },
  { who: 'caller', text: 'All done, Ajju. Only one more year and I finish.', pause: 900 },
  { who: 'elder', text: 'One more year. And you are studying in... where is it now? I forget.', pause: 600, stuck: true },
  { who: 'elder', text: 'Malaysia! Very good. Then you come home to Mumbai?', pause: 800 },
  { who: 'caller', text: "Yes Ajju, straight home. I'll call you again on Sunday.", pause: 900 },
  { who: 'elder', text: 'Okay beta. Eat properly. Bye.', pause: 800 },
];

/** What Mira says and keeps after the demo call when ILMU is not reachable. */
export const DEMO_FALLBACK_SUMMARY = {
  summary: 'Ram called. His exams are done, he finishes university in Malaysia next year, and he will call again on Sunday.',
  memory: 'Ram told you he finishes university next year and is coming home to Mumbai.',
  nextPoints: ['Ask Ram about his Sunday', 'His plans after university'],
};
