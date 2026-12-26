/**
 * Extra faculty profile details (office hours, email, specialization) from the 491 campus dataset,
 * keyed by normalized name so they enrich both mock and live backend Person records seamlessly.
 */
import type { Person } from '../api/types';

export interface FacultyExtra {
  email: string;
  officeHours: string;
  specialization: string;
}

const BY_NAME: Record<string, FacultyExtra> = {
  'tolga kurtuluş çapın': {
    email: 'tolga.capin@tedu.edu.tr',
    officeHours: 'Mon 10:00–12:00 · Wed 14:00–16:00',
    specialization: 'Computer Graphics, Virtual Reality, AI',
  },
  'selin aradağ çelebioglu': {
    email: 'selin.aradag@tedu.edu.tr',
    officeHours: 'Tue 13:00–15:00 · Thu 10:00–12:00',
    specialization: 'Fluid Mechanics, CFD, Machine Learning',
  },
  'namık günay erkal': {
    email: 'namik.erkal@tedu.edu.tr',
    officeHours: 'Mon 11:00–13:00 · Fri 10:00–12:00',
    specialization: 'Architectural History, Ottoman Architecture',
  },
  'neşe gurallar': {
    email: 'nese.gurallar@tedu.edu.tr',
    officeHours: 'Tue 10:00–12:00 · Thu 13:00–15:00',
    specialization: 'Architectural Design, Urban Studies',
  },
  'elif zeynep serper': {
    email: 'elif.serper@tedu.edu.tr',
    officeHours: 'Tue 11:00–13:00 · Thu 14:00–16:00',
    specialization: 'Operations Research, Scheduling',
  },
  'burze yaşar': {
    email: 'burze.yasar@tedu.edu.tr',
    officeHours: 'Mon 10:00–12:00 · Fri 13:00–15:00',
    specialization: 'Finance, Economics, Asset Pricing',
  },
  'hakan emekci': {
    email: 'hakan.emekci@tedu.edu.tr',
    officeHours: 'Mon 14:00–16:00 · Fri 10:00–12:00',
    specialization: 'Databases, Data Engineering',
  },
  'mehmet evren coşkun': {
    email: 'evren.coskun@tedu.edu.tr',
    officeHours: 'Mon 10:00–12:00 · Thu 13:00–15:00',
    specialization: 'Software Engineering, Distributed Systems',
  },
  'müslüm bozyiğit': {
    email: 'muslum.bozyigit@tedu.edu.tr',
    officeHours: 'Tue 14:00–16:00 · Wed 10:00–12:00',
    specialization: 'Computer Networks, IoT, Embedded Systems',
  },
};

export function facultyExtra(p: Pick<Person, 'name'>): FacultyExtra | null {
  return BY_NAME[p.name.trim().toLocaleLowerCase('tr')] ?? null;
}
