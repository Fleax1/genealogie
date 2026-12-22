import { describe, expect, it } from 'vitest'
import { archiveName, archiveTime, isBackupDue, reportBackup, sortArchives } from './schedule.ts'

const at = (text: string) => Date.parse(`2026-12-${text}:00Z`)

describe('isBackupDue', () => {
  it('demande une première sauvegarde dès le démarrage', () => {
    expect(isBackupDue(at('22T15:00'), null, null)).toBe(true)
  })

  it('attend l’échéance de la nuit suivante', () => {
    const last = at('22T02:01')
    expect(isBackupDue(at('22T23:59'), last, last)).toBe(false)
    expect(isBackupDue(at('23T01:59'), last, last)).toBe(false)
    expect(isBackupDue(at('23T02:00'), last, last)).toBe(true)
  })

  it('rattrape une nuit où l’appli était arrêtée', () => {
    expect(isBackupDue(at('23T09:00'), at('22T02:01'), null)).toBe(true)
  })

  it('attend une heure après un échec', () => {
    expect(isBackupDue(at('23T02:30'), at('22T02:01'), at('23T02:00'))).toBe(false)
    expect(isBackupDue(at('23T03:00'), at('22T02:01'), at('23T02:00'))).toBe(true)
  })
})

describe('reportBackup', () => {
  it('distingue une sauvegarde récente, ancienne, absente ou ratée', () => {
    expect(reportBackup(at('23T04:00'), at('22T02:01'), false).status).toBe('ok')
    expect(reportBackup(at('23T04:02'), at('22T02:01'), false).status).toBe('late')
    expect(reportBackup(at('23T04:00'), null, false)).toEqual({ status: 'late', lastBackupAt: null })
    expect(reportBackup(at('23T02:10'), at('22T02:01'), true).status).toBe('failed')
  })
})

describe('nom des archives', () => {
  it('porte la date et se relit', () => {
    const name = archiveName(at('22T02:01'))
    expect(name).toBe('genealogie-2026-12-22T02-01-00Z.tar.gz.age')
    expect(archiveTime(name)).toBe(at('22T02:01'))
  })

  it('ignore les autres fichiers', () => {
    const [old, recent] = [archiveName(at('21T02:00')), archiveName(at('22T02:00'))]
    expect(sortArchives([old, `${recent}.partiel`, 'notes.txt', recent])).toEqual([recent, old])
  })
})
