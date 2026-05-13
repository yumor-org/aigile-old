export interface PlannedTask {
  title: string;
  summary: string;
  requirements: string[];
  completionCriteria: string[];
  technicalContext: string;
  dependsOn: number[];
}

export interface TaskPlan {
  tasks: PlannedTask[];
}
