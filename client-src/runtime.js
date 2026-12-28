const React = require('react');
const h = React.createElement;
const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } = React;

const NS = 'skillsConsole';
const PANEL_ID = 'skills-console';
const API_BASE = '/skills-console/api';
const EMPTY_SKILLS = [];
const EMPTY_PENDING = Object.freeze({});
