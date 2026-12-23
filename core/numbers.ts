const number = new Intl.NumberFormat('fr-FR')
export const formatNumber = (value: number | bigint) => number.format(value)
export const plural = (value: number, one: string, many = `${one}s`) => `${formatNumber(value)} ${value < 2 ? one : many}`
export const formatKm = (km: number) => (km < 1 ? 'même commune' : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: km < 10 ? 1 : 0 }).format(km)} km`)
