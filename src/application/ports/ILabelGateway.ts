export interface LabelDefinition {
  name: string;
  color: string;
  description: string;
}

export interface ILabelGateway {
  /** ラベルを作成する。既に存在する場合は false を返す。 */
  createLabel(label: LabelDefinition): Promise<boolean>;
}
