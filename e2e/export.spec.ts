import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { file, tinyPng, witnesses } from '../tests/support/family.ts'
import { buildZip } from '../tests/support/zip.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const result = (page: Page) => page.getByTestId('result')
const prepare = (page: Page) => page.getByRole('button', { name: 'Préparer le fichier' }).click()
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return
  await page.evaluate('scrollTo(0, 0)')
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled', fullPage: true })
}
async function download(page: Page) {
  const waiting = page.waitForEvent('download')
  await result(page).getByRole('link', { name: 'Télécharger' }).click()
  return readFileSync(await (await waiting).path())
}

test('exporter un arbre avec ses images, puis le relire dans un nouvel arbre', async ({ page }) => {
  const name = treeName('Famille Exemple')
  await createTree(page, name)
  const lines = [...witnesses.slice(0, 2), '1 OBJE @O1@', ...witnesses.slice(2), '0 @O1@ OBJE', '1 FILE acte.png', '2 FORM image/png']
  await chooseFile(page, buildZip([{ name: 'gedcom.ged', content: file(...lines) }, { name: 'acte.png', content: tinyPng }]), 'a.gdz')
  await expect(counter(page, 'Individus')).toHaveText('4')
  await page.getByRole('link', { name: 'Exporter' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Exporter l’arbre')
  await shot(page, 'choix')
  await expectNoOverflow(page)
  await prepare(page)
  await expect(result(page)).toContainText('4 personnes, 1 famille, 0 source, 1 image')
  await expect(result(page)).toContainText('Rien n’est laissé de côté')
  await shot(page, 'gdz')
  await expectNoOverflow(page)
  const content = await download(page)

  await createTree(page, `${name} bis`)
  await chooseFile(page, content, 'relu.gdz')
  await expect(counter(page, 'Individus')).toHaveText('4')
  await expect(counter(page, 'Médias')).toHaveText('1')
})

test('exporter une branche en 5.5.1, avec la liste de ce qui change', async ({ page }) => {
  await createTree(page, treeName('Branche'))
  await chooseFile(page, file(...witnesses))
  await expect(counter(page, 'Individus')).toHaveText('4')
  await page.getByRole('link', { name: 'Exporter' }).click()
  await page.getByRole('radio', { name: /^GEDCOM 5\.5\.1/ }).click()
  await page.getByRole('radio', { name: 'Une personne et ses ancêtres' }).click()
  await expect(page.getByRole('button', { name: 'Préparer le fichier' })).toBeDisabled()
  await page.getByLabel('Chercher une personne').fill('jean')
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByTestId('branch')).toContainText('3 personnes dans cette branche')
  await prepare(page)
  await expect(result(page)).toContainText('3 personnes, 1 famille')
  await expect(result(page)).toContainText('Gardé, mais écrit autrement')
  await expect(result(page)).toContainText('Témoin, parrain ou proche cité dans un événement')
  await shot(page, 'branche')
  await expectNoOverflow(page)
  const text = (await download(page)).toString('utf8')
  expect(text).toContain('2 VERS 5.5.1')
  expect(text).toContain('Rose Modèle')
  // Un autre choix demande un autre fichier.
  await page.getByRole('radio', { name: 'Tout l’arbre' }).click()
  await expect(result(page)).toBeHidden()
})
