# Salta, Drac!

Un joc d'arcade de creuar carrils amb aire barceloní i modernista. Guia el **drac de trencadís** a través del trànsit i del mar fins als nínxols de la façana ondulada de la Pedrera.

A la versió 2 la càmera va darrere del drac, en perspectiva: la carretera i el mar s'allunyen cap a l'horitzó, on es veuen Montjuïc, la torre del telefèric, la Sagrada Família i la Torre Glòries. La versió 1, amb vista des de dalt, és a l'etiqueta [`v1.0`](../../tree/v1.0).

## Com es juga

- **Fletxes** o **WASD**: saltar una casella. Al mòbil, llisca el dit cap on vulguis saltar; un toc fa saltar endavant. En vertical, el tauler s'adapta a la pantalla i la càmera segueix el drac.
- **P** o **Esc**: pausa.
- **M**: activar o desactivar el so.

Comences a la vorera de panot de flor. Primer has de creuar cinc carrils de carretera (taxis negres i grocs, bicis, el bus turístic de dos pisos, patinets i autobusos articulats) fins al passeig del mig. Després creues el mar saltant sobre golondrines, ferris, taules de pàdel i boies de trencadís. Compte: algunes boies s'enfonsen de tant en tant!

Quan omples els cinc nínxols de la façana, passes de nivell i tot va més de pressa. Cada vida té 30 segons.

### Punts

| Acció | Punts |
| --- | --- |
| Cada fila nova que avances | 10 |
| Arribar a un nínxol | 50 + 10 per cada segon que et queda |
| Omplir els cinc nínxols | 1.000 |

El rècord es desa al navegador.

## Executar-lo

No cal instal·lar res: obre `index.html` amb el navegador.

Per publicar-lo a internet, activa **GitHub Pages** a *Settings → Pages* d'aquest repositori (branca `main`, carpeta arrel). Tingues en compte que, si el repositori és privat, GitHub Pages pot requerir un pla de pagament.

## Fitxers

- `index.html`: estructura de la pàgina i pantalles d'inici i final.
- `style.css`: estil (pedra, trencadís, adaptació al mòbil).
- `game.js`: tota la lògica i el dibuix del joc, fet amb codi sobre canvas, amb una projecció en perspectiva sense biblioteques externes.

Els vehicles i les embarcacions s'inspiren en els de Barcelona, però no porten logotips ni noms de cap empresa real.
