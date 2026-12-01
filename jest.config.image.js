import base from './jest.config.js';

/**
 * Jest config for the Docker image build (see Dockerfile). The image build context excludes
 * `.github` and `doc` (see .dockerignore) so CI and agent metadata never enter the image, but
 * test/agentic/routing.test.js validates exactly that metadata against the full checkout.
 * That contract suite runs in the CI quality job; the image build runs every app test instead.
 */
export default {
    ...base,
    testPathIgnorePatterns: [...base.testPathIgnorePatterns, '<rootDir>/test/agentic/'],
};
