import "server-only";

import type { DashboardRole } from "./config";
import type { DashboardPreview } from "./dashboard-data";

export const roleDashboardPreviews: Record<DashboardRole, DashboardPreview> = {
  trainer: {
    firstName: "Avery",
    scope: "Atelier House",
    feature: { title: "Strength fundamentals", detail: "09:00 · Studio One · 45 min" },
    metrics: ["18", "12", "24"],
    panels: {
      schedule: {
        caption: "Today",
        rows: [
          { marker: "09:00", title: "Strength fundamentals", subtitle: "Studio One · Small group", tag: "45 min", tone: "sage" },
          { marker: "11:30", title: "Mobility assessment", subtitle: "Private studio · Maya Chen", tag: "30 min" },
          { marker: "16:15", title: "Performance coaching", subtitle: "Studio Two · Small group", tag: "60 min" },
        ],
      },
      workload: {
        caption: "This week",
        measures: [
          { label: "Coaching hours", value: 18, max: 24, detail: "18 of 24 hours" },
          { label: "Programming hours", value: 6, max: 8, detail: "6 of 8 hours", tone: "gold" },
        ],
      },
      "assigned-members": {
        rows: [
          { title: "Maya Chen", subtitle: "Mobility & strength", marker: "MC", tag: "Check-in due", tone: "gold" },
          { title: "Jonah Reed", subtitle: "Strength progression", marker: "JR", tag: "On track", tone: "sage" },
          { title: "Leila Hart", subtitle: "Return to training", marker: "LH", tag: "Assessment", tone: "neutral" },
        ],
      },
      "workout-assignments": {
        rows: [
          { title: "Lower-body strength", subtitle: "Assigned to 6 members", tag: "Active", tone: "sage" },
          { title: "Movement prep", subtitle: "Assigned to 4 members", tag: "Active", tone: "sage" },
        ],
      },
      "member-activity": {
        rows: [
          { title: "Maya Chen completed Movement prep", subtitle: "Workout completion", tag: "Today" },
          { title: "Jonah Reed logged a training session", subtitle: "Member check-in", tag: "Yesterday" },
        ],
      },
    },
  },
  member: {
    firstName: "Maya",
    scope: "Atelier House",
    feature: { title: "Mobility assessment", detail: "Tuesday · 11:30 · Private studio" },
    metrics: ["9", "6", "3 weeks"],
    panels: {
      membership: {
        rows: [
          { title: "Studio Access", subtitle: "Monthly studio and group training plan", tag: "Sample active", tone: "sage" },
          { title: "Plan period", subtitle: "December 1 – December 31" },
        ],
      },
      attendance: {
        caption: "This month",
        measures: [
          { label: "Visits toward your goal", value: 9, max: 12, detail: "9 of 12 visits" },
        ],
      },
      workouts: {
        rows: [
          { title: "Movement prep", subtitle: "Mobility · 25 min", tag: "Assigned", tone: "sage" },
          { title: "Lower-body strength", subtitle: "Strength · 45 min", tag: "Assigned", tone: "sage" },
        ],
      },
      progress: {
        caption: "Sessions logged",
        measures: [
          { label: "Three weeks ago", value: 1, max: 4, detail: "1 session", tone: "gold" },
          { label: "Two weeks ago", value: 2, max: 4, detail: "2 sessions", tone: "gold" },
          { label: "Last week", value: 3, max: 4, detail: "3 sessions" },
        ],
      },
      sessions: {
        rows: [
          { marker: "11:30", title: "Mobility assessment", subtitle: "Tuesday · Private studio", tag: "30 min" },
          { marker: "07:30", title: "Strength fundamentals", subtitle: "Friday · Studio One", tag: "45 min" },
        ],
      },
      notifications: {
        rows: [
          { title: "Your training plan was updated", subtitle: "Studio announcement", tag: "Today", tone: "gold" },
          { title: "Session reminder", subtitle: "Mobility assessment · Tuesday", tag: "Yesterday" },
        ],
      },
    },
  },
  "super-admin": {
    scope: "Studio Precision Platform",
    feature: { title: "3 open requests", detail: "2 standard · 1 awaiting response" },
    metrics: ["12", "10", "2"],
    panels: {
      "gym-tenants": {
        caption: "Sample tenant records",
        rows: [
          { marker: "AH", title: "Atelier House", subtitle: "Tenant ST-001 · Central district", tag: "Active", tone: "sage" },
          { marker: "NF", title: "Northstar Fitness", subtitle: "Tenant ST-002 · North district", tag: "Active", tone: "sage" },
          { marker: "MF", title: "Meridian Fieldhouse", subtitle: "Tenant ST-003 · West district", tag: "Suspended", tone: "gold" },
        ],
      },
      "tenant-status": {
        measures: [
          { label: "Active gyms", value: 10, max: 12, detail: "10 of 12" },
          { label: "Suspended gyms", value: 2, max: 12, detail: "2 of 12", tone: "gold" },
        ],
      },
      "platform-activity": {
        rows: [
          { title: "Northstar Fitness completed onboarding", subtitle: "Tenant lifecycle", tag: "Today" },
          { title: "Meridian Fieldhouse status was reviewed", subtitle: "Platform administration", tag: "Yesterday" },
        ],
      },
      support: {
        rows: [
          { title: "Reporting question", subtitle: "Case SUP-014", tag: "Open", tone: "sage" },
          { title: "Workspace access question", subtitle: "Case SUP-011", tag: "Awaiting reply", tone: "gold" },
        ],
      },
    },
  },
};
