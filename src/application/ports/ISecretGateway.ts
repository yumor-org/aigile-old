export interface ISecretGateway {
  setRepoSecret(name: string, value: string): Promise<void>;
}
