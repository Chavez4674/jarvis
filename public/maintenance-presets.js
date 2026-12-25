/* Motivos de mantenimiento ya escritos. Los usa el panel de admin
   (para elegirlos) y el servidor (motivo por defecto). */
(function (root) {

    const PRESETS = [
        { id: "general", label: "Actualización del sistema",
          message: "Estamos actualizando JARVIS para que funcione mejor.",
          details: ["Mejoras generales", "Corrección de errores"] },
        { id: "modelo", label: "Mejora de la IA",
          message: "Estamos mejorando la inteligencia de JARVIS.",
          details: ["Actualización del modelo de IA", "Respuestas más precisas"] },
        { id: "funciones", label: "Nuevas funciones",
          message: "Estamos instalando funciones nuevas.",
          details: ["Agregando novedades", "Pruebas antes de abrir"] },
        { id: "errores", label: "Corrección de errores",
          message: "Estamos arreglando un problema que detectamos.",
          details: ["Corrigiendo el fallo", "Verificando que todo funcione"] },
        { id: "servidor", label: "Servidor y base de datos",
          message: "Estamos dando mantenimiento al servidor.",
          details: ["Revisión del servidor", "Mantenimiento de la base de datos"] },
        { id: "seguridad", label: "Seguridad",
          message: "Estamos reforzando la seguridad de JARVIS.",
          details: ["Actualización de seguridad", "Protección de las cuentas"] }
    ];

    if (typeof module !== "undefined" && module.exports) module.exports = PRESETS;
    else root.JX_MAINTENANCE_PRESETS = PRESETS;

})(this);
