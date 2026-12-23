/** Códigos de tipo de ruta de Transcaribe y de las busetas (DESIGN.md · Códigos de tipo de ruta). Iguales en los dos temas. */
export const COLOR_DE_RUTA: Record<string, string> = {
  troncal: '#0B6E6E',
  pretroncal: '#A61E5A',
  alimentadora: '#7A4A1C',
  complementaria: '#5B3A8C',
  buseta: '#8A5A00',
};
export const COLOR_SIN_TIPO = '#4B5F70';

export function colorDeRuta(tipo: string | null | undefined): string {
  return (tipo && COLOR_DE_RUTA[tipo.toLowerCase()]) || COLOR_SIN_TIPO;
}

/** Tipo de ruta por la letra del código cuando el backend no lo manda: T troncal, X pretroncal, A alimentadora, C complementaria, B buseta. */
export function tipoPorCodigo(codigo: string): string | null {
  switch (codigo.charAt(0).toUpperCase()) {
    case 'T':
      return 'troncal';
    case 'X':
      return 'pretroncal';
    case 'A':
      return 'alimentadora';
    case 'C':
      return 'complementaria';
    case 'B':
      return 'buseta';
    default:
      return null;
  }
}
