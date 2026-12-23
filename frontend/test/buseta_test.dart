import 'package:flutter_test/flutter_test.dart';
import 'package:karta/core/format.dart';
import 'package:karta/features/trip/domain/trip_models.dart';

void main() {
  test('pesos con punto de miles', () {
    expect(pesos(4000), r'$4.000');
    expect(pesos(900), r'$900');
    expect(pesos(1250000), r'$1.250.000');
  });

  test('la ficha de una buseta resume su frecuencia', () {
    FichaDeBuseta ficha(Map<String, dynamic> extra) => FichaDeBuseta.fromJson({
          'acto': 'Decreto 383 de 1989',
          'empresas': ['Pemape'],
          'vehiculos': 90,
          'pasaje': 4000,
          'confianza': 'media',
          'aviso': 'Recorrido según el Decreto 383 de 1989.',
          ...extra,
        });
    expect(
        ficha({
          'frecuencias': [
            {'desde': '05:00', 'hasta': '06:59', 'cada_min': 4},
            {'desde': '07:00', 'hasta': '21:50', 'cada_min': 20},
          ]
        }).frecuenciaEnTexto,
        'cada 4 a 20 min');
    expect(
        ficha({
          'frecuencias': [
            {'desde': '05:00', 'hasta': '22:00', 'cada_min': 7}
          ]
        }).frecuenciaEnTexto,
        'cada 7 min');
    expect(ficha({'despachos': ['05:00', '06:30']}).frecuenciaEnTexto, '2 salidas al día');
    expect(ficha({}).frecuenciaEnTexto, isNull);
  });

  test('un tramo en buseta trae su pasaje y su aviso', () {
    final tramo = Leg.fromJson({
      'modo': 'bus',
      'desde': 'A',
      'hasta': 'B',
      'distancia_m': 3000,
      'duracion_min': 12,
      'espera_min': 4,
      'ruta': 'B25',
      'nombre_ruta': 'Socorro – Castillogrande',
      'tipo_ruta': 'buseta',
      'pasaje': 4000,
      'aviso_buseta': 'Pasaje: \$4.000 en efectivo, aparte del de Transcaribe.',
      'paradas': [],
      'alternativas': [],
      'vagones': [],
      'geometria': {
        'type': 'LineString',
        'coordinates': [
          [-75.5, 10.4],
          [-75.49, 10.41]
        ]
      },
    });
    expect(tramo.esBuseta, isTrue);
    expect(tramo.pasaje, 4000);
    expect(tramo.avisoBuseta, contains('aparte'));
  });
}
